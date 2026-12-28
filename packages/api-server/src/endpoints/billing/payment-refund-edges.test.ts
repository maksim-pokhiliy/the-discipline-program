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
  PAID_AT,
  PAID_PERIOD_END,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_DAY, type PurchaseStand } from "../../test/purchase-stand";
import {
  createPaidSubscription,
  createPlanOnSale,
  createProductOnSale,
} from "../../test/storefront-fixtures";

import { recordPayment } from "./payment-record";

const NEXT_DAY = new Date(PAID_AT.getTime() + MS_PER_DAY);

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const refundAt = async ({ purchase, invoice }: InvoicedPurchase, now: Date): Promise<void> => {
  refundInvoice(invoice, now);
  await recordPayment({ purchaseId: purchase.id, state: invoiceStateOf(invoice), now });
};

const coverUntil = async (
  { buyer }: PurchaseStand,
  days: number,
  ...onSale: Parameters<typeof createProductOnSale>
) =>
  createPaidSubscription(buyer.id, await createProductOnSale(...onSale), {
    currentPeriodStart: PAID_AT,
    currentPeriodEnd: new Date(PAID_AT.getTime() + days * MS_PER_DAY),
  });

describe("a full refund after the only period was over", () => {
  it("keeps the instant at which the access had closed", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createAppliedPurchase(stand);

    await refundAt(paid, new Date(PAID_PERIOD_END.getTime() + MS_PER_DAY));

    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      status: "EXPIRED",
      currentPeriodEnd: PAID_PERIOD_END,
      endedAt: PAID_PERIOD_END,
    });
  });
});

describe("a payment first seen refunded over a row in its grace", () => {
  it("leaves the grace as it was", async () => {
    const stand = await createPurchaseStand(ids);
    const graceEndsAt = new Date(PAID_AT.getTime() + 2 * MS_PER_DAY);

    await createPaidSubscription(stand.buyer.id, stand.onSale, {
      status: "PAST_DUE",
      autoRenew: true,
      currentPeriodStart: new Date(PAID_AT.getTime() - 28 * MS_PER_DAY),
      currentPeriodEnd: PAID_AT,
      graceEndsAt,
    });
    await refundAt(await createInvoicedPurchase(stand), NEXT_DAY);

    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      status: "PAST_DUE",
      autoRenew: false,
      graceEndsAt,
    });
  });
});

describe("the enrollment in a personal copy whose subscription was refunded", () => {
  it("moves to a subscription that copies the source and not to one that joins it", async () => {
    const source = await createPlanOnSale(ids);
    const copy = await createPlanOnSale(ids);
    const stand = await createPurchaseStand(
      ids,
      await createProductOnSale(ids, { plans: [source], delivery: "COPY" }),
    );
    const paid = await createAppliedPurchase(stand);
    const { id } = await createTestSubscribedEnrollment(
      copy.id,
      stand.buyer.id,
      copy.creatorId,
      paid.subscription.id,
    );

    await cleanupRaw.planEnrollment.update({
      where: { id },
      data: { copiedFromPlanId: source.id },
    });
    await coverUntil(stand, 20, ids, { plans: [source], delivery: "JOIN" });

    const copying = await coverUntil(stand, 10, ids, { plans: [source], delivery: "COPY" });

    await refundAt(paid, NEXT_DAY);

    expect(await cleanupRaw.planEnrollment.findUnique({ where: { id } })).toMatchObject({
      subscriptionId: copying.id,
    });
  });
});
