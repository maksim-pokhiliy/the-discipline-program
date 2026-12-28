import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling, textOf } from "../../test/billing-observers";
import { payInvoice } from "../../test/fake-payment";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listTransactions,
  PAID_AT,
  PAID_PERIOD_END,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_MINUTE,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { createPaidSubscription } from "../../test/storefront-fixtures";

const PERIOD_OVER = "billing.payment.period_over";

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createPaidAndAppliedAt = async (
  now: Date,
): Promise<{ stand: PurchaseStand; paid: InvoicedPurchase }> => {
  const stand = await createPurchaseStand(ids);
  const paid = await createInvoicedPurchase(stand);

  payInvoice(paid.invoice, PAID_AT);
  stand.clock.set(now);

  return { stand, paid };
};

const receive = ({ webhook, payment }: PurchaseStand, { invoice }: InvoicedPurchase) =>
  webhook.receive(payment.tell(invoice));

const observePeriodOver = () => {
  const { reports } = observeBilling();

  return () => reports.map(textOf).filter((report) => report.includes(PERIOD_OVER));
};

describe("a payment that is applied when its whole period is over", () => {
  it("is reported once with its ids, however often it is told", async () => {
    const { stand, paid } = await createPaidAndAppliedAt(new Date(PAID_PERIOD_END.getTime() + 1));
    const readReports = observePeriodOver();

    await receive(stand, paid);
    payInvoice(paid.invoice, new Date(PAID_AT.getTime() + MS_PER_MINUTE));
    await receive(stand, paid);

    expect(await listTransactions(stand.buyer.id)).toMatchObject([{ periodEnd: PAID_PERIOD_END }]);

    const reports = readReports();

    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain(paid.purchase.id);
  });

  it("is not reported a millisecond before the end of the period", async () => {
    const { stand, paid } = await createPaidAndAppliedAt(new Date(PAID_PERIOD_END.getTime() - 1));
    const readReports = observePeriodOver();

    await receive(stand, paid);

    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    expect(readReports()).toEqual([]);
  });

  it("is not reported when its period begins at the end of an earlier one", async () => {
    const { stand, paid } = await createPaidAndAppliedAt(new Date(PAID_PERIOD_END.getTime() + 1));

    await createPaidSubscription(stand.buyer.id, stand.onSale, {
      autoRenew: false,
      currentPeriodStart: new Date(PAID_AT.getTime() - MS_PER_DAY),
      currentPeriodEnd: new Date(PAID_PERIOD_END.getTime() + MS_PER_DAY),
    });

    const readReports = observePeriodOver();

    await receive(stand, paid);

    expect(await listTransactions(stand.buyer.id)).toMatchObject([
      { periodStart: new Date(PAID_PERIOD_END.getTime() + MS_PER_DAY) },
    ]);
    expect(readReports()).toEqual([]);
  });
});
