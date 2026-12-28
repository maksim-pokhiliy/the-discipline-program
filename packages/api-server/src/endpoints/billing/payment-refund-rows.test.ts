import { type Subscription } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestSubscribedEnrollment,
} from "../../test/billing-helpers";
import { invoiceStateOf, refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createAppliedPayment,
  createAppliedPurchase,
  createInvoicedPurchase,
  type InvoicedPurchase,
  listTransactions,
  PAID_AT,
  PAID_PERIOD_END,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_MINUTE,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  createPaidSubscription,
  createProductOnSale,
  readPurchase,
} from "../../test/storefront-fixtures";

import { encryptCardToken } from "./card-token-cipher";
import { recordPayment } from "./payment-record";

const REFUNDED_AT = new Date(PAID_AT.getTime() + MS_PER_DAY);
const NOW = new Date(REFUNDED_AT.getTime() + MS_PER_MINUTE);
const NEXT_PERIOD_END = new Date(PAID_PERIOD_END.getTime() + 28 * MS_PER_DAY);

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const refund = async (
  { purchase, invoice }: InvoicedPurchase,
  returnedCents?: number,
  now = NOW,
): Promise<void> => {
  refundInvoice(invoice, REFUNDED_AT, returnedCents);
  await recordPayment({ purchaseId: purchase.id, state: invoiceStateOf(invoice), now });
};

const readRefunds = async ({ buyer }: PurchaseStand) =>
  (await listTransactions(buyer.id)).filter(({ kind }) => kind === "REFUND");

const createRenewing = async (stand: PurchaseStand) =>
  createAppliedPurchase(stand, {
    purchase: { autoRenew: true },
    subscription: { cardToken: encryptCardToken("synthetic-card-token-00", stand.buyer.id) },
  });

const accessOf = (row: Subscription | null) => ({
  status: row?.status,
  autoRenew: row?.autoRenew,
  currentPeriodStart: row?.currentPeriodStart,
  currentPeriodEnd: row?.currentPeriodEnd,
  canceledAt: row?.canceledAt,
  endedAt: row?.endedAt,
  cardToken: row?.cardToken,
});

describe("a partial refund", () => {
  it("is written down and changes no access", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createRenewing(stand);

    await refund(paid, 40_000);

    expect(await readRefunds(stand)).toMatchObject([
      {
        subscriptionId: paid.subscription.id,
        amountCents: 40_000,
        providerTxId: paid.invoice.providerRef,
        idempotencyKey: `monobank:${paid.invoice.providerRef}:refund`,
        paidAt: REFUNDED_AT,
        periodStart: null,
        periodEnd: null,
      },
    ]);
    expect(accessOf(await readSubscriptionTo(stand.buyer.id, stand.onSale))).toEqual(
      accessOf(paid.subscription),
    );
  });

  it.each([
    ["raises the total by a greater one", 70_000, 70_000],
    ["keeps the total at an equal one", 40_000, 40_000],
    ["keeps the total at a smaller one", 10_000, 40_000],
  ])("told again %s", async (_name, returnedCents, amountCents) => {
    const stand = await createPurchaseStand(ids);
    const paid = await createRenewing(stand);

    await refund(paid, 40_000);
    await refund(paid, returnedCents);

    expect(await readRefunds(stand)).toMatchObject([{ amountCents }]);
    expect(accessOf(await readSubscriptionTo(stand.buyer.id, stand.onSale))).toEqual(
      accessOf(paid.subscription),
    );
  });

  it("that grows to the whole amount takes the period back once", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createAppliedPurchase(stand);
    const next = { paidAt: PAID_AT, periodStart: PAID_PERIOD_END, periodEnd: NEXT_PERIOD_END };

    await cleanupRaw.subscription.update({
      where: { id: paid.subscription.id },
      data: { currentPeriodEnd: NEXT_PERIOD_END },
    });
    await createAppliedPayment(stand, paid.subscription.id, next);
    await refund(paid, 40_000);
    await refund(paid);
    await refund(paid);

    const takenMs = PAID_PERIOD_END.getTime() - NOW.getTime();

    expect(await readRefunds(stand)).toMatchObject([
      { amountCents: paid.purchase.amountCents, periodStart: NOW, periodEnd: PAID_PERIOD_END },
    ]);
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      status: "ACTIVE",
      currentPeriodEnd: new Date(NEXT_PERIOD_END.getTime() - takenMs),
    });
  });
});

describe("a full refund", () => {
  it("told twice takes the days once", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createAppliedPurchase(stand);

    await cleanupRaw.subscription.update({
      where: { id: paid.subscription.id },
      data: { currentPeriodEnd: NEXT_PERIOD_END },
    });
    await createAppliedPayment(stand, paid.subscription.id, {
      paidAt: PAID_AT,
      periodStart: PAID_PERIOD_END,
      periodEnd: NEXT_PERIOD_END,
    });
    await refund(paid);

    const afterTheFirst = await readSubscriptionTo(stand.buyer.id, stand.onSale);

    await refund(paid, undefined, new Date(NOW.getTime() + MS_PER_DAY));

    expect(afterTheFirst?.currentPeriodEnd).not.toEqual(NEXT_PERIOD_END);
    expect(accessOf(await readSubscriptionTo(stand.buyer.id, stand.onSale))).toEqual(
      accessOf(afterTheFirst),
    );
    expect(await readRefunds(stand)).toHaveLength(1);
  });

  it("clears the card and the auto-renewal also when another period stays", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createRenewing(stand);

    await cleanupRaw.subscription.update({
      where: { id: paid.subscription.id },
      data: { currentPeriodEnd: NEXT_PERIOD_END },
    });
    await createAppliedPayment(stand, paid.subscription.id, {
      paidAt: PAID_AT,
      periodStart: PAID_PERIOD_END,
      periodEnd: NEXT_PERIOD_END,
    });
    await refund(paid);

    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      status: "ACTIVE",
      autoRenew: false,
      cardToken: null,
    });
  });
});

describe("a full refund that came before the delivery", () => {
  it("leaves nothing to deliver", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createAppliedPurchase(stand);

    expect(paid.purchase.deliveredAt).toBeNull();

    await refund(paid);

    expect(await readPurchase(paid.purchase.id)).toMatchObject({
      stage: "PAID",
      deliveredAt: expect.any(Date),
    });
  });
});

describe("a payment first seen after it came back in full", () => {
  it("is written down with its refund and buys nothing", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand);

    await refund(paid);

    const { amountCents } = paid.purchase;

    expect(await listTransactions(stand.buyer.id)).toMatchObject([
      { kind: "ONE_OFF", amountCents, periodStart: null, periodEnd: null },
      { kind: "REFUND", amountCents, paidAt: REFUNDED_AT },
    ]);
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toBeNull();
  });

  it("closes the purchase, which has nothing left to deliver", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand);

    await refund(paid);

    expect(await readPurchase(paid.purchase.id)).toMatchObject({
      stage: "CLOSED",
      deliveredAt: expect.any(Date),
    });
  });

  it("takes only the auto-renewal and the card of a row that is there", async () => {
    const stand = await createPurchaseStand(ids);
    const { subscription } = await createRenewing(stand);
    const again = await createInvoicedPurchase(stand, { autoRenew: true });

    await refund(again);

    expect(accessOf(await readSubscriptionTo(stand.buyer.id, stand.onSale))).toEqual({
      ...accessOf(subscription),
      autoRenew: false,
      cardToken: null,
    });
  });
});

describe("an enrollment whose subscription was refunded", () => {
  const enrollBuyer = async (stand: PurchaseStand, subscriptionId: string) => {
    const [plan] = stand.onSale.plans;

    if (plan === undefined) {
      throw new Error("the product on sale has no plan");
    }

    return createTestSubscribedEnrollment(plan.id, stand.buyer.id, plan.creatorId, subscriptionId);
  };

  it("points to the open subscription that covers its plan and ends last", async () => {
    const stand = await createPurchaseStand(ids);
    const { buyer, onSale } = stand;
    const paid = await createAppliedPurchase(stand);
    const enrollment = await enrollBuyer(stand, paid.subscription.id);
    const coverUntil = async (days: number) =>
      createPaidSubscription(buyer.id, await createProductOnSale(ids, { plans: onSale.plans }), {
        currentPeriodStart: PAID_AT,
        currentPeriodEnd: new Date(NOW.getTime() + days * MS_PER_DAY),
      });

    await coverUntil(10);

    const last = await coverUntil(20);

    await coverUntil(-0.5);
    await refund(paid);

    expect(
      await cleanupRaw.planEnrollment.findUnique({ where: { id: enrollment.id } }),
    ).toMatchObject({ subscriptionId: last.id });
  });
});
