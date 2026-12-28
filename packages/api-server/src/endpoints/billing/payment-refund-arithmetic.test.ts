import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { createInvoicedPurchase, readSubscriptionTo } from "../../test/payment-fixtures";
import { createPurchaseStand } from "../../test/purchase-stand";

import {
  createRow,
  createThreePeriods,
  day,
  type Days,
  LAST_DAY,
  type PaidPeriods,
  payPeriod,
  PERIODS,
  readDaysOf,
  readEndDay,
  readPeriods,
  readRowOf,
  refundOn,
} from "./__fixtures__/three-paid-periods";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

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

describe("a full refund after a later payment came back in part", () => {
  it("moves the later payment, whose own full refund then takes the moved days", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createThreePeriods(stand);

    await refundOn(paid.C, 1, 40_000);
    await refundOn(paid.A, 2);

    expect({ end: await readEndDay(stand), ...(await readPeriods(paid)) }).toEqual({
      end: 10,
      A: [0, 4],
      B: [2, 6],
      C: [6, 10],
    });

    await refundOn(paid.C, 3);

    expect(await readRowOf(paid.C, "REFUND")).toMatchObject({
      amountCents: paid.C.purchase.amountCents,
      periodStart: day(6),
      periodEnd: day(10),
    });
    expect(await readEndDay(stand)).toBe(6);
  });
});

describe("a full refund after a later payment came back in full", () => {
  it("moves neither the last payment that came back nor its refund", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createThreePeriods(stand);

    await refundOn(paid.C, 1);
    await refundOn(paid.A, 2);

    expect(await readPeriods(paid)).toEqual({ A: [0, 4], B: [2, 6], C: [8, 12] });
    expect(await readDaysOf(paid.C, "REFUND")).toEqual([8, 12]);
    expect(await readEndDay(stand)).toBe(6);
  });

  it("moves the payment behind the one that came back, and not that one nor its refund", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createThreePeriods(stand);

    await refundOn(paid.B, 1);
    await refundOn(paid.A, 2);

    expect(await readPeriods(paid)).toEqual({ A: [0, 4], B: [4, 8], C: [2, 6] });
    expect(await readDaysOf(paid.B, "REFUND")).toEqual([4, 8]);
    expect(await readEndDay(stand)).toBe(6);
  });
});
