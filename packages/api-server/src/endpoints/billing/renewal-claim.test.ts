import { afterAll, describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestPrice,
} from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import { createAppliedPayment } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import {
  after,
  CHARGE_LIFE_MS,
  createPaidRenewal,
  createSubscriber,
  type RenewingOptions,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { listPurchases, readPurchase, readSubscription } from "../../test/storefront-fixtures";

import { claimRenewal } from "./renewal-claim";

const NOW = PURCHASE_NOW;
const DAY_LATER = after(NOW, MS_PER_DAY);
const RENEWED_CENTS = 111_000;
const ONE_OFF_CENTS = 222_000;

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const claim = ({ stand: { buyer, onSale } }: Subscriber) =>
  claimRenewal({ userId: buyer.id, productId: onSale.product.id, now: NOW });

const NOT_DUE_CASES: [name: string, options: RenewingOptions][] = [
  ["a millisecond before the end of its period", { endsAt: after(NOW, 1) }],
  ["given by hand", { subscription: { provider: "MANUAL" } }],
  ["given free", { subscription: { provider: "FREE" } }],
  ["that does not renew", { subscription: { autoRenew: false } }],
  ["that was cancelled", { form: "cancelled", endsAt: NOW }],
  ["that expired", { form: "expired" }],
  [
    "at the end of its grace",
    { form: "in-grace", subscription: { graceEndsAt: NOW, nextChargeAt: null } },
  ],
  ["whose next charge is a millisecond ahead", { subscription: { nextChargeAt: after(NOW, 1) } }],
  [
    "in its grace, whose repeat is a millisecond ahead",
    { form: "in-grace", subscription: { nextChargeAt: after(NOW, 1) } },
  ],
];

describe("the claim of a row that is not due", () => {
  it.each(NOT_DUE_CASES)("records and writes nothing: one %s", async (_name, options) => {
    const subscriber = await createSubscriber(ids, options);

    expect(await claim(subscriber)).toEqual({ kind: "not-charged", reason: "NOT_DUE" });
    expect(await listPurchases(subscriber.stand.buyer.id)).toEqual([subscriber.purchase]);
    expect(await readSubscription(subscriber.subscription.id)).toEqual(subscriber.subscription);
  });
});

const DUE_CASES: [name: string, options: RenewingOptions][] = [
  ["at the end of its period", {}],
  ["whose next charge is now", { subscription: { nextChargeAt: NOW } }],
  ["long after the end of its period", { endsAt: after(NOW, -5 * MS_PER_DAY) }],
  [
    "in its grace, a millisecond before the grace ends",
    { form: "in-grace", subscription: { graceEndsAt: after(NOW, 1), nextChargeAt: null } },
  ],
  ["in its grace, whose repeat is now", { form: "in-grace", subscription: { nextChargeAt: NOW } }],
];

describe("the claim of a due row", () => {
  it.each(DUE_CASES)(
    "records one charge and puts the next one a day ahead: one %s",
    async (_name, options) => {
      const subscriber = await createSubscriber(ids, options);
      const { stand, subscription, purchase: sold } = subscriber;
      const claimed = await claim(subscriber);

      expect(claimed).toMatchObject({
        kind: "claimed",
        encryptedCard: subscription.cardToken,
        purchase: {
          userId: stand.buyer.id,
          productId: sold.productId,
          priceId: sold.priceId,
          kind: "RENEWAL",
          autoRenew: true,
          amountCents: sold.amountCents,
          currency: sold.currency,
          periodCount: sold.periodCount,
          periodUnit: sold.periodUnit,
          expiresAt: after(NOW, CHARGE_LIFE_MS),
          productTitle: stand.onSale.product.title,
        },
      });

      const records = await listPurchases(stand.buyer.id);

      expect(records).toHaveLength(2);
      expect(records).toContainEqual(
        expect.objectContaining({
          id: claimed.kind === "claimed" ? claimed.purchase.id : "",
          kind: "RENEWAL",
          stage: "CLAIMED",
          providerRef: null,
          deliveredAt: null,
          createdAt: NOW,
          expiresAt: after(NOW, CHARGE_LIFE_MS),
        }),
      );
      expect(await readSubscription(subscription.id)).toEqual({
        ...subscription,
        nextChargeAt: DAY_LATER,
        updatedAt: expect.any(Date),
      });
    },
  );

  it("records no charge when the row cannot be written", async () => {
    const subscriber = await createSubscriber(ids);
    const { id: userId } = subscriber.stand.buyer;
    const refusal = await refuseWrites({
      table: "app_subscriptions",
      column: "userId",
      value: userId,
    });

    try {
      await expect(claim(subscriber)).rejects.toThrow();
      expect(await refusal.countRefused()).toBeGreaterThan(0);
    } finally {
      await refusal.allow();
    }

    expect(await listPurchases(userId)).toEqual([subscriber.purchase]);
  });
});

const termsOf = async (subscriber: Subscriber) => {
  const claimed = await claim(subscriber);

  if (claimed.kind !== "claimed") {
    throw new Error(`the row was not claimed: ${claimed.kind}`);
  }

  const { priceId, amountCents, currency, periodCount, periodUnit } = await readPurchase(
    claimed.purchase.id,
  );

  return { priceId, amountCents, currency, periodCount, periodUnit };
};

describe("the terms of a charge", () => {
  it("are those of the sale after the price was edited and taken off", async () => {
    const subscriber = await createSubscriber(ids);
    const { purchase, stand } = subscriber;

    await cleanupRaw.price.update({
      where: { id: stand.onSale.price.id },
      data: { amountCents: 999_000, periodCount: 1, periodUnit: "YEAR", isActive: false },
    });

    expect(await termsOf(subscriber)).toEqual({
      priceId: purchase.priceId,
      amountCents: purchase.amountCents,
      currency: purchase.currency,
      periodCount: 4,
      periodUnit: "WEEK",
    });
  });

  it("are those of the latest paid renewal and not of a one-off payment made since", async () => {
    const subscriber = await createSubscriber(ids);
    const { stand, subscription } = subscriber;
    const { id: priceId } = await createTestPrice(stand.onSale.product.id, {
      amountCents: 1,
      isActive: false,
    });
    const renewedAt = after(NOW, -2 * MS_PER_DAY);
    const boughtAt = after(NOW, -MS_PER_DAY);

    await createPaidRenewal(
      stand,
      subscription.id,
      { paidAt: renewedAt, periodStart: renewedAt, periodEnd: boughtAt },
      { priceId, amountCents: RENEWED_CENTS, periodCount: 3, periodUnit: "DAY" },
    );
    await createAppliedPayment(
      stand,
      subscription.id,
      { paidAt: boughtAt, periodStart: boughtAt, periodEnd: NOW },
      { amountCents: ONE_OFF_CENTS, kind: "EXTENSION", deliveredAt: boughtAt },
    );

    expect(await termsOf(subscriber)).toMatchObject({
      priceId,
      amountCents: RENEWED_CENTS,
      periodCount: 3,
      periodUnit: "DAY",
    });
  });
});

const withoutCard: RenewingOptions = { subscription: { cardToken: null } };

describe("the claim of a due row without a card", () => {
  it("names the latest auto-renewing purchase that has an invoice, and writes nothing", async () => {
    const subscriber = await createSubscriber(ids, withoutCard);
    const { stand, subscription } = subscriber;
    const paidAt = after(NOW, -3 * MS_PER_DAY);
    const period = { paidAt, periodStart: paidAt, periodEnd: NOW };
    const latest = await createAppliedPayment(stand, subscription.id, period, {
      autoRenew: true,
      deliveredAt: paidAt,
    });

    await createPaidRenewal(stand, subscription.id, {
      ...period,
      paidAt: after(paidAt, MS_PER_HOUR),
    });
    await createAppliedPayment(
      stand,
      subscription.id,
      { ...period, paidAt: after(paidAt, 2 * MS_PER_HOUR) },
      { deliveredAt: paidAt },
    );

    const before = await listPurchases(stand.buyer.id);

    expect(await claim(subscriber)).toEqual({
      kind: "card-missing",
      lastPurchase: {
        purchaseId: latest.purchase.id,
        providerRef: latest.invoice.providerRef,
      },
    });
    expect(await listPurchases(stand.buyer.id)).toEqual(before);
    expect(await readSubscription(subscription.id)).toEqual(subscription);
  });

  it("names none when the purchase has no invoice", async () => {
    const subscriber = await createSubscriber(ids, withoutCard);

    await cleanupRaw.purchase.update({
      where: { id: subscriber.purchase.id },
      data: { providerRef: null },
    });

    expect(await claim(subscriber)).toEqual({ kind: "card-missing", lastPurchase: null });
    expect(await readSubscription(subscriber.subscription.id)).toEqual(subscriber.subscription);
  });
});
