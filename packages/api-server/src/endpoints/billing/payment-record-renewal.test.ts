import { afterAll, describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestPrice,
} from "../../test/billing-helpers";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { holdAthleteLock, untilAllWait } from "../../test/lock-waiters";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listCoachesOf,
  listTransactions,
  storedCardOf,
} from "../../test/payment-fixtures";
import { MS_PER_MINUTE, MS_PER_SECOND, type PurchaseStand } from "../../test/purchase-stand";
import {
  after,
  createInvoicedRenewal,
  createSubscriber,
  NEXT_PERIOD_END,
  PERIOD_END,
  type RowForm,
} from "../../test/renewal-fixtures";
import { settleByRead } from "../../test/settlement-doors";
import { readPurchase, readSubscription } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const CHARGED_CENTS = 99_000;
const LATER_CARD_TOKEN = "synthetic-card-token-02";
const NEXT_END_FROM_THE_GRACE = new Date("2027-04-06T11:00:00.000Z");

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createPaidCharge = async (
  stand: PurchaseStand,
  overrides: Parameters<typeof createInvoicedRenewal>[1] = {},
): Promise<InvoicedPurchase> => {
  const charge = await createInvoicedRenewal(stand, overrides);

  stand.clock.advance(MS_PER_MINUTE);
  payInvoice(charge.invoice, stand.clock.now());

  return charge;
};

const listRenewals = async (userId: string) =>
  (await listTransactions(userId)).filter(({ kind }) => kind === "RENEWAL");

const readAthleteSide = async (athleteId: string) => {
  const enrollments = await cleanupRaw.planEnrollment.findMany({
    where: { athleteId },
    orderBy: { id: "asc" },
    include: { plan: true },
  });

  return {
    enrollments,
    coaches: await listCoachesOf(athleteId),
    profile: await cleanupRaw.athleteProfile.findUnique({ where: { userId: athleteId } }),
  };
};

describe("a paid charge", () => {
  it.each(["JOIN", "COPY"] as const)(
    "writes one RENEWAL and leaves the program as it was, delivered by %s",
    async (delivery) => {
      const { stand, subscription } = await createSubscriber(ids, { onSale: { delivery } });
      const { id: userId } = stand.buyer;

      await cleanupRaw.planEnrollment.updateMany({
        where: { athleteId: userId },
        data: { status: "PAUSED" },
      });

      const before = await readAthleteSide(userId);
      const charge = await createPaidCharge(stand, { purchase: { amountCents: CHARGED_CENTS } });

      await settleByRead(stand, charge);

      expect(await listRenewals(userId)).toMatchObject([
        {
          subscriptionId: subscription.id,
          amountCents: CHARGED_CENTS,
          currency: charge.purchase.currency,
          status: "SUCCEEDED",
          providerTxId: charge.invoice.providerRef,
          periodStart: PERIOD_END,
          periodEnd: NEXT_PERIOD_END,
        },
      ]);
      expect(await listTransactions(userId)).toHaveLength(2);
      expect(await readPurchase(charge.purchase.id)).toMatchObject({
        stage: "PAID",
        deliveredAt: expect.any(Date),
      });
      expect(await readSubscription(subscription.id)).toMatchObject({
        status: "ACTIVE",
        currentPeriodStart: PERIOD_END,
        currentPeriodEnd: NEXT_PERIOD_END,
      });
      expect(await readAthleteSide(userId)).toEqual(before);
    },
  );

  it("buys one period when it is applied twice, one after the other", async () => {
    const { stand, subscription } = await createSubscriber(ids);
    const charge = await createPaidCharge(stand);

    await settleByRead(stand, charge);
    await settleByRead(stand, charge);

    expect(await listRenewals(stand.buyer.id)).toHaveLength(1);
    expect(await listTransactions(stand.buyer.id)).toHaveLength(2);
    expect(await readSubscription(subscription.id)).toMatchObject({
      currentPeriodEnd: NEXT_PERIOD_END,
    });
  });

  it("buys one period when it is applied twice at once", async () => {
    const { stand, subscription } = await createSubscriber(ids);
    const charge = await createPaidCharge(stand);
    const held = await holdAthleteLock(stand.buyer.id);
    const settling = [settleByRead(stand, charge), settleByRead(stand, charge)];

    try {
      await untilAllWait(settling, "pg_advisory_xact_lock");
    } finally {
      await held.commit();
      await Promise.allSettled(settling);
    }

    await Promise.all(settling);

    expect(await listRenewals(stand.buyer.id)).toHaveLength(1);
    expect(await listTransactions(stand.buyer.id)).toHaveLength(2);
    expect(await readSubscription(subscription.id)).toMatchObject({
      currentPeriodEnd: NEXT_PERIOD_END,
    });
  });
});

type KeptCase = [name: string, form: RowForm, isCardShown: boolean, nextEnd: Date];

const KEPT_CASES: KeptCase[] = [
  ["at the end of the period, no card in the invoice", "due", false, NEXT_PERIOD_END],
  ["at the end of the period, another card in it", "due", true, NEXT_PERIOD_END],
  ["in the grace, no card in the invoice", "in-grace", false, NEXT_END_FROM_THE_GRACE],
  ["in the grace, another card in it", "in-grace", true, NEXT_END_FROM_THE_GRACE],
];

describe("the row after a paid charge", () => {
  it.each(KEPT_CASES)(
    "keeps its card, its auto-renewal and its price: %s",
    async (_name, form, isCardShown, nextEnd) => {
      const { stand, subscription } = await createSubscriber(ids, { form });
      const { id: priceId } = await createTestPrice(stand.onSale.product.id);
      const charge = await createPaidCharge(stand, { purchase: { priceId } });

      charge.invoice.facts = {
        ...charge.invoice.facts,
        storedCard: isCardShown ? storedCardOf(stand.buyer.id, LATER_CARD_TOKEN) : null,
      };
      await settleByRead(stand, charge);

      expect(subscription.cardToken).toEqual(expect.any(String));
      expect(await readSubscription(subscription.id)).toMatchObject({
        status: "ACTIVE",
        autoRenew: true,
        cardToken: subscription.cardToken,
        priceId: subscription.priceId,
        currentPeriodEnd: nextEnd,
        graceEndsAt: null,
      });
    },
  );

  it("is still cancelled, with its period and no card, when the cancel came after the payment", async () => {
    const { stand, subscription } = await createSubscriber(ids);
    const charge = await createPaidCharge(stand);
    const canceledAt = after(stand.clock.now(), MS_PER_SECOND);

    stand.clock.set(canceledAt);
    await createBillingSubscriptionApi({ now: () => canceledAt }).cancel(
      stand.buyer.id,
      subscription.id,
    );
    await settleByRead(stand, charge);

    expect(await listRenewals(stand.buyer.id)).toMatchObject([
      { periodStart: PERIOD_END, periodEnd: NEXT_PERIOD_END },
    ]);
    expect(await readSubscription(subscription.id)).toMatchObject({
      status: "CANCELED",
      canceledAt,
      cardToken: null,
      currentPeriodEnd: NEXT_PERIOD_END,
    });
  });

  it("is still cancelled, without a card, when the cancel came before the payment", async () => {
    const { stand, subscription } = await createSubscriber(ids);
    const charge = await createInvoicedRenewal(stand);
    const canceledAt = after(stand.clock.now(), MS_PER_SECOND);

    await createBillingSubscriptionApi({ now: () => canceledAt }).cancel(
      stand.buyer.id,
      subscription.id,
    );
    stand.clock.advance(MS_PER_MINUTE);
    payInvoice(charge.invoice, stand.clock.now());
    await settleByRead(stand, charge);

    const [renewal, ...others] = await listRenewals(stand.buyer.id);

    expect(others).toEqual([]);
    expect(renewal?.periodEnd).toEqual(expect.any(Date));
    expect(await readSubscription(subscription.id)).toMatchObject({
      status: "CANCELED",
      canceledAt,
      cardToken: null,
      currentPeriodEnd: renewal?.periodEnd,
    });
  });

  it("holds the period and nothing to charge when the athlete was deleted during the call", async () => {
    const { stand, subscription } = await createSubscriber(ids);
    const charge = await createPaidCharge(stand);

    await cleanupRaw.user.update({
      where: { id: stand.buyer.id },
      data: { deletedAt: stand.clock.now() },
    });
    await settleByRead(stand, charge);

    expect(await listRenewals(stand.buyer.id)).toHaveLength(1);
    expect(await readPurchase(charge.purchase.id)).toMatchObject({ stage: "PAID" });
    expect(await readSubscription(subscription.id)).toMatchObject({
      autoRenew: false,
      cardToken: null,
      currentPeriodEnd: NEXT_PERIOD_END,
    });
  });
});

const NEXT_CHARGE_CASES: [
  name: string,
  form: RowForm,
  pay: (stand: PurchaseStand) => Promise<InvoicedPurchase>,
][] = [
  ["a charge at the end of the period", "due", (stand) => createInvoicedRenewal(stand)],
  ["a repeat in the grace", "in-grace", (stand) => createInvoicedRenewal(stand)],
  [
    "a one-off payment in the grace",
    "in-grace",
    (stand) => createInvoicedPurchase(stand, { kind: "PAY_NOW" }),
  ],
  [
    "an auto-renewing payment in the grace",
    "in-grace",
    (stand) => createInvoicedPurchase(stand, { kind: "PAY_NOW", autoRenew: true }),
  ],
  [
    "a one-off payment over a running period",
    "running",
    (stand) => createInvoicedPurchase(stand, { kind: "EXTENSION" }),
  ],
];

describe("the pause of the charges", () => {
  it.each(NEXT_CHARGE_CASES)("is over after %s", async (_name, form, pay) => {
    const { stand, subscription } = await createSubscriber(ids, {
      form,
      subscription: { nextChargeAt: after(PERIOD_END, MS_PER_MINUTE) },
    });
    const paid = await pay(stand);

    payInvoice(paid.invoice, stand.clock.now());
    await settleByRead(stand, paid);

    expect(await readPurchase(paid.purchase.id)).toMatchObject({ stage: "PAID" });
    expect(await readSubscription(subscription.id)).toMatchObject({ nextChargeAt: null });
  });
});
