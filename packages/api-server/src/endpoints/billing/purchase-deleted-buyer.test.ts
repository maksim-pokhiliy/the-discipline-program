import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling, textOf } from "../../test/billing-observers";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listCoachesOf,
  listEventsOf,
  listLiveEnrollments,
  listTransactions,
  PAID_AT,
  PAID_PERIOD_END,
  readSubscriptionTo,
  storedCardOf,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_MINUTE,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  createPaidSubscription,
  createPlanOnSale,
  createProductOnSale,
  readPurchase,
} from "../../test/storefront-fixtures";

import { encryptCardToken } from "./card-token-cipher";

const INCOMPLETE = "billing.delivery.incomplete";
const ROW_END = new Date(PAID_AT.getTime() + 10 * MS_PER_DAY);

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createDeletedBuyer = async (
  autoRenew: boolean,
): Promise<{ stand: PurchaseStand; paid: InvoicedPurchase }> => {
  const plans = [await createPlanOnSale(ids), await createPlanOnSale(ids)];
  const stand = await createPurchaseStand(ids, await createProductOnSale(ids, { plans }));
  const paid = await createInvoicedPurchase(stand, { autoRenew });

  await cleanupRaw.user.update({ where: { id: stand.buyer.id }, data: { deletedAt: PAID_AT } });
  payInvoice(paid.invoice, PAID_AT, storedCardOf(stand.buyer.id));
  stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));

  return { stand, paid };
};

const receive = ({ webhook, payment }: PurchaseStand, { invoice }: InvoicedPurchase) =>
  webhook.receive(payment.tell(invoice));

const FORMS = [
  ["an auto-renewing", true, "INITIAL"],
  ["a one-off", false, "ONE_OFF"],
] as const;

describe("a payment of a buyer whose account is deleted", () => {
  it.each(FORMS)(
    "is recorded with its period and its kind, and does not renew: %s one",
    async (_name, autoRenew, kind) => {
      const { stand, paid } = await createDeletedBuyer(autoRenew);

      await receive(stand, paid);

      expect(await listTransactions(stand.buyer.id)).toMatchObject([
        {
          kind,
          status: "SUCCEEDED",
          amountCents: paid.purchase.amountCents,
          paidAt: PAID_AT,
          periodStart: PAID_AT,
          periodEnd: PAID_PERIOD_END,
        },
      ]);
      expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
        status: "ACTIVE",
        currentPeriodEnd: PAID_PERIOD_END,
        autoRenew: false,
        cardToken: null,
      });
    },
  );

  it.each(FORMS)(
    "ends the renewal of the row it extends, and its card: %s one",
    async (_name, autoRenew) => {
      const { stand, paid } = await createDeletedBuyer(autoRenew);

      await createPaidSubscription(stand.buyer.id, stand.onSale, {
        autoRenew: true,
        currentPeriodStart: new Date(PAID_AT.getTime() - 18 * MS_PER_DAY),
        currentPeriodEnd: ROW_END,
        cardToken: encryptCardToken("synthetic-card-token-00", stand.buyer.id),
      });
      await receive(stand, paid);

      expect(await listTransactions(stand.buyer.id)).toMatchObject([{ periodStart: ROW_END }]);
      expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
        autoRenew: false,
        cardToken: null,
      });
    },
  );

  it("counts as delivered, without a program and without a coach", async () => {
    const { stand, paid } = await createDeletedBuyer(false);

    await receive(stand, paid);

    expect(await readPurchase(paid.purchase.id)).toMatchObject({
      stage: "PAID",
      deliveredAt: expect.any(Date),
    });
    expect(await listLiveEnrollments(stand.buyer.id)).toEqual([]);
    expect(await listCoachesOf(stand.buyer.id)).toEqual([]);
    expect(await listEventsOf(ids, paid.invoice)).toMatchObject([
      { processedAt: expect.any(Date), error: null },
    ]);
  });

  it("is told once as a delivery that found no athlete", async () => {
    const { stand, paid } = await createDeletedBuyer(false);
    const { reports, linesOf } = observeBilling();

    await receive(stand, paid);

    expect(linesOf(INCOMPLETE)).toHaveLength(1);
    expect(reports).toHaveLength(1);

    const report = textOf([linesOf(INCOMPLETE), reports]);

    for (const told of [paid.purchase.id, stand.onSale.product.id, "ATHLETE_DELETED"]) {
      expect(report).toContain(told);
    }
  });
});
