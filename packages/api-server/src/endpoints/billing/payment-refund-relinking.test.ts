import { type PlanEnrollment, type Subscription } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestSubscribedEnrollment,
} from "../../test/billing-helpers";
import { invoiceStateOf, refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createAppliedPurchase,
  createInvoicedPurchase,
  type InvoicedPurchase,
  listLiveEnrollments,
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
  type ProductOnSale,
  readPurchase,
} from "../../test/storefront-fixtures";

import { recordPayment } from "./payment-record";

const NOW = new Date(PAID_AT.getTime() + MS_PER_MINUTE);
const RETURNED_IN_PART = 40_000;

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const refund = async (
  { purchase, invoice }: InvoicedPurchase,
  returnedCents?: number,
): Promise<void> => {
  refundInvoice(invoice, PAID_AT, returnedCents);
  await recordPayment({ purchaseId: purchase.id, state: invoiceStateOf(invoice), now: NOW });
};

const subscribe = (
  { buyer }: PurchaseStand,
  onSale: ProductOnSale,
  days: number,
  autoRenew = false,
): Promise<Subscription> =>
  createPaidSubscription(buyer.id, onSale, {
    autoRenew,
    currentPeriodStart: new Date(PAID_AT.getTime() - MS_PER_DAY),
    currentPeriodEnd: new Date(PAID_AT.getTime() + days * MS_PER_DAY),
  });

const coverUntil = async (stand: PurchaseStand, days: number): Promise<Subscription> =>
  subscribe(stand, await createProductOnSale(ids, { plans: stand.onSale.plans }), days);

const enroll = async (
  { buyer, onSale }: PurchaseStand,
  subscriptionId: string,
): Promise<PlanEnrollment> => {
  const [plan] = onSale.plans;

  if (plan === undefined) {
    throw new Error("the product on sale has no plan");
  }

  return createTestSubscribedEnrollment(plan.id, buyer.id, plan.creatorId, subscriptionId);
};

const readEnrollment = (id: string): Promise<PlanEnrollment> =>
  cleanupRaw.planEnrollment.findUniqueOrThrow({ where: { id } });

describe("a payment first seen after it came back in part", () => {
  it("buys its whole period and leaves the program to be delivered", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand);

    paid.invoice.facts = { ...paid.invoice.facts, createdAt: PAID_AT };
    await refund(paid, RETURNED_IN_PART);

    expect(await listTransactions(stand.buyer.id)).toMatchObject([
      { kind: "ONE_OFF", periodEnd: PAID_PERIOD_END },
      { kind: "REFUND", amountCents: RETURNED_IN_PART, periodStart: null, periodEnd: null },
    ]);
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      status: "ACTIVE",
      currentPeriodEnd: PAID_PERIOD_END,
    });
    expect(await readPurchase(paid.purchase.id)).toMatchObject({
      stage: "PAID",
      deliveredAt: null,
    });
  });

  it("gives the program when a message tells of it", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase, invoice } = await createInvoicedPurchase(stand);

    refundInvoice(invoice, PAID_AT, RETURNED_IN_PART);
    stand.clock.set(NOW);
    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await listLiveEnrollments(stand.buyer.id)).toMatchObject([
      { planId: stand.onSale.plans[0]?.id, status: "ACTIVE" },
    ]);
    expect(await readPurchase(purchase.id)).toMatchObject({ deliveredAt: expect.any(Date) });
  });
});

describe("a payment first seen after it came back in full, over a row that renewed itself", () => {
  it.each([
    ["moves his enrollment to the cover that ends later", 20, "cover"],
    ["leaves his enrollment when the cover ends earlier", 5, "row"],
  ] as const)("%s", async (_name, coverDays, winner) => {
    const stand = await createPurchaseStand(ids);
    const row = await subscribe(stand, stand.onSale, 10, true);
    const cover = await coverUntil(stand, coverDays);
    const { id } = await enroll(stand, row.id);

    await refund(await createInvoicedPurchase(stand, { autoRenew: true }));

    expect(await readEnrollment(id)).toMatchObject({ subscriptionId: { row, cover }[winner].id });
  });
});

describe("a full refund, over an enrollment that the coach removed", () => {
  it("leaves the removed one as it was and moves the live one", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createAppliedPurchase(stand);
    const cover = await coverUntil(stand, 20);
    const { id: removedId } = await enroll(stand, paid.subscription.id);
    const removed = await cleanupRaw.planEnrollment.update({
      where: { id: removedId },
      data: { status: "REMOVED", deletedAt: PAID_AT },
    });
    const live = await enroll(stand, paid.subscription.id);

    await refund(paid);

    expect(await readEnrollment(removedId)).toEqual(removed);
    expect(await readEnrollment(live.id)).toMatchObject({ subscriptionId: cover.id });
  });
});
