import { type Subscription, type Transaction } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestSubscription,
} from "../../test/billing-helpers";
import { invoiceStateOf, refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createAppliedPayment,
  createInvoicedPurchase,
  type InvoicedPurchase,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_MINUTE,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";

import { recordPayment } from "./payment-record";

type Days = [start: number, end: number];
type PaidPeriods = Record<"A" | "B" | "C", InvoicedPurchase>;

const PERIODS: Record<keyof PaidPeriods, Days> = { A: [0, 4], B: [4, 8], C: [8, 12] };
const LAST_DAY = 12;

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const day = (count: number): Date => new Date(PURCHASE_NOW.getTime() + count * MS_PER_DAY);

const dayOf = (instant: Date | null | undefined): number | null =>
  instant ? (instant.getTime() - PURCHASE_NOW.getTime()) / MS_PER_DAY : null;

const createRow = ({ buyer, onSale }: PurchaseStand, lastDay: number): Promise<Subscription> =>
  createTestSubscription(buyer.id, onSale.product.id, {
    provider: "MONOBANK",
    priceId: onSale.price.id,
    status: "ACTIVE",
    autoRenew: false,
    currentPeriodStart: day(0),
    currentPeriodEnd: day(lastDay),
  });

const payPeriod = (stand: PurchaseStand, subscriptionId: string, [start, end]: Days) =>
  createAppliedPayment(stand, subscriptionId, {
    paidAt: day(0),
    periodStart: day(start),
    periodEnd: day(end),
  });

const createThreePeriods = async (stand: PurchaseStand): Promise<PaidPeriods> => {
  const { id } = await createRow(stand, LAST_DAY);

  return {
    A: await payPeriod(stand, id, PERIODS.A),
    B: await payPeriod(stand, id, PERIODS.B),
    C: await payPeriod(stand, id, PERIODS.C),
  };
};

const refundOn = async (
  { purchase, invoice }: InvoicedPurchase,
  dayOfRefund: number,
): Promise<{ refundedAt: Date }> => {
  const now = day(dayOfRefund);
  const refundedAt = new Date(now.getTime() - MS_PER_MINUTE);

  refundInvoice(invoice, refundedAt);
  await recordPayment({ purchaseId: purchase.id, state: invoiceStateOf(invoice), now });

  return { refundedAt };
};

const readRowOf = (
  { invoice }: InvoicedPurchase,
  kind: "ONE_OFF" | "REFUND",
): Promise<Transaction | null> =>
  cleanupRaw.transaction.findFirst({ where: { providerTxId: invoice.providerRef, kind } });

const readPeriods = async (paid: PaidPeriods): Promise<Record<string, unknown>> => {
  const rows = {
    A: await readRowOf(paid.A, "ONE_OFF"),
    B: await readRowOf(paid.B, "ONE_OFF"),
    C: await readRowOf(paid.C, "ONE_OFF"),
  };

  return Object.fromEntries(
    Object.entries(rows).map(([name, row]) => [
      name,
      [dayOf(row?.periodStart), dayOf(row?.periodEnd)],
    ]),
  );
};

const readEndDay = async ({ buyer, onSale }: PurchaseStand): Promise<number | null> =>
  dayOf((await readSubscriptionTo(buyer.id, onSale))?.currentPeriodEnd);

type RefundCase = {
  name: string;
  of: keyof PaidPeriods;
  on: number;
  end: number;
  taken: Days;
  periods: Record<keyof PaidPeriods, Days>;
};

const REFUNDS: RefundCase[] = [
  {
    name: "the running period",
    of: "A",
    on: 1,
    end: 9,
    taken: [1, 4],
    periods: { A: [0, 4], B: [1, 5], C: [5, 9] },
  },
  {
    name: "the last period, not begun",
    of: "C",
    on: 1,
    end: 8,
    taken: [8, 12],
    periods: PERIODS,
  },
  {
    name: "a period in the middle, not begun",
    of: "B",
    on: 1,
    end: 8,
    taken: [4, 8],
    periods: { A: [0, 4], B: [4, 8], C: [4, 8] },
  },
];

describe("a full refund of one of three paid periods", () => {
  it.each(REFUNDS)("ends the row earlier by $name", async ({ of, on, end }) => {
    const stand = await createPurchaseStand(ids);
    const paid = await createThreePeriods(stand);

    await refundOn(paid[of], on);

    expect(await readEndDay(stand)).toBe(end);
  });

  it.each(REFUNDS)("moves only the payments that follow $name", async ({ of, on, periods }) => {
    const stand = await createPurchaseStand(ids);
    const paid = await createThreePeriods(stand);

    await refundOn(paid[of], on);

    expect(await readPeriods(paid)).toEqual(periods);
  });

  it.each(REFUNDS)("writes down what was taken of $name", async ({ of, on, taken }) => {
    const stand = await createPurchaseStand(ids);
    const paid = await createThreePeriods(stand);
    const { purchase, invoice } = paid[of];
    const { refundedAt } = await refundOn(paid[of], on);
    const subscription = await readSubscriptionTo(stand.buyer.id, stand.onSale);

    expect(await readRowOf(paid[of], "REFUND")).toMatchObject({
      subscriptionId: subscription?.id,
      provider: "MONOBANK",
      status: "SUCCEEDED",
      amountCents: purchase.amountCents,
      currency: "UAH",
      idempotencyKey: `monobank:${invoice.providerRef}:refund`,
      paidAt: refundedAt,
      periodStart: day(taken[0]),
      periodEnd: day(taken[1]),
    });
  });

  it("counts a second refund from the dates the first one left", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createThreePeriods(stand);

    await refundOn(paid.A, 1);
    await refundOn(paid.B, 2);

    expect({ end: await readEndDay(stand), ...(await readPeriods(paid)) }).toEqual({
      end: 6,
      A: [0, 4],
      B: [1, 5],
      C: [2, 6],
    });
    expect(await readRowOf(paid.B, "REFUND")).toMatchObject({
      periodStart: day(2),
      periodEnd: day(5),
    });
  });

  it("takes no day of a period that is used up", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createThreePeriods(stand);

    await refundOn(paid.A, 5);

    expect(await readRowOf(paid.A, "REFUND")).toMatchObject({
      amountCents: paid.A.purchase.amountCents,
    });
    expect({ end: await readEndDay(stand), ...(await readPeriods(paid)) }).toEqual({
      end: LAST_DAY,
      ...PERIODS,
    });
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      status: "ACTIVE",
      autoRenew: false,
    });
  });
});

describe("a full refund of the only paid period", () => {
  it("closes the access at once", async () => {
    const stand = await createPurchaseStand(ids);
    const { id } = await createRow(stand, 4);
    const only = await payPeriod(stand, id, [0, 4]);

    await refundOn(only, 1);

    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      status: "EXPIRED",
      autoRenew: false,
      currentPeriodStart: day(0),
      currentPeriodEnd: day(1),
      endedAt: day(1),
      cardToken: null,
    });
    expect(await readRowOf(only, "REFUND")).toMatchObject({
      periodStart: day(1),
      periodEnd: day(4),
    });
  });
});

describe("a full refund that took no day", () => {
  it("has no dates when the period was used up", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createThreePeriods(stand);

    await refundOn(paid.A, 5);

    expect(await readRowOf(paid.A, "REFUND")).toMatchObject({ periodStart: null, periodEnd: null });
  });

  it("has no dates when the payment is first seen with it", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand);

    await refundOn(paid, 1);

    expect(await readRowOf(paid, "REFUND")).toMatchObject({ periodStart: null, periodEnd: null });
  });
});
