import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import { failReads } from "../../test/billing-run-fixtures";
import {
  changeOrder,
  cleanupOrderFixtures,
  createOrderStand,
  newEmail,
  type OrderStand,
  readAccount,
  readOrder,
} from "../../test/order-fixtures";
import {
  BUYER_NAME,
  buyAsStranger,
  type OpenedOrder,
  openOrder,
  payPage,
  tellOrder,
} from "../../test/order-flows";
import { listLiveEnrollments, listTransactions } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { readPurchase } from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

describe("the question to the bank by the secret of an order", () => {
  it("makes a paid page a purchase without a message and without the hourly run", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    payPage(stand, opened);
    expect(await stand.orders.readStatus(opened.secret)).toMatchObject({ state: "CHECKING" });

    await stand.orders.askBank(opened.secret);

    expect(await stand.orders.readStatus(opened.secret)).toMatchObject({
      state: "RECEIVED",
      account: { hasPassword: false, email: opened.email },
    });
    expect(await readOrder(opened.order.id)).toMatchObject({ stage: "PAID" });
  });

  it("is asked once in ten seconds, over any number of requests at once", async () => {
    const stand = await createOrderStand(ids);
    const { secret } = await openOrder(stand);
    const countReads = () => stand.payment.countCalls("fetchPurchase");

    await Promise.all(Array.from({ length: 6 }, () => stand.orders.askBank(secret)));
    expect(countReads()).toBe(1);

    stand.clock.advance(9 * MS_PER_SECOND);
    await stand.orders.askBank(secret);
    expect(countReads()).toBe(1);

    stand.clock.advance(MS_PER_SECOND);
    await stand.orders.askBank(secret);
    expect(countReads()).toBe(2);
  });

  it("is counted for each order apart", async () => {
    const stand = await createOrderStand(ids);
    const [one, other] = [await openOrder(stand), await openOrder(stand)];

    await stand.orders.askBank(one.secret);
    await stand.orders.askBank(other.secret);

    expect(stand.payment.calls.filter(({ method }) => method === "fetchPurchase")).toEqual([
      { method: "fetchPurchase", subject: one.invoice.providerRef },
      { method: "fetchPurchase", subject: other.invoice.providerRef },
    ]);
  });
});

const openWithoutEnd = async (stand: OrderStand): Promise<OpenedOrder> => {
  const opened = await openOrder(stand);

  stand.clock.advance(MS_PER_DAY + 2 * MS_PER_HOUR);
  await changeOrder(opened.order.id, { stage: "UNCONFIRMED", failureCode: "NO_END" });

  return opened;
};

describe("the question about an order whose page has no end", () => {
  it("makes it a purchase when it turns out paid", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openWithoutEnd(stand);

    payPage(stand, opened);
    await stand.orders.askBank(opened.secret);

    expect(await stand.orders.readStatus(opened.secret)).toMatchObject({ state: "RECEIVED" });
    expect(await readOrder(opened.order.id)).toMatchObject({ stage: "PAID" });
    expect(await readPurchase(opened.order.id)).toMatchObject({ stage: "PAID" });
  });

  it("is asked once in ten seconds, over any number of requests", async () => {
    const stand = await createOrderStand(ids);
    const { secret } = await openWithoutEnd(stand);
    const countReads = () => stand.payment.countCalls("fetchPurchase");

    await Promise.all(Array.from({ length: 6 }, () => stand.orders.askBank(secret)));
    expect(countReads()).toBe(1);

    stand.clock.advance(9 * MS_PER_SECOND);
    await stand.orders.askBank(secret);
    expect(countReads()).toBe(1);

    stand.clock.advance(MS_PER_SECOND);
    await stand.orders.askBank(secret);
    expect(countReads()).toBe(2);
  });
});

const NEVER_ASKED: [name: string, data: Parameters<typeof changeOrder>[1]][] = [
  ["a claim without a page", { stage: "CLAIMED", providerRef: null }],
  ["a page that ended", { stage: "CLOSED" }],
  ["money returned in full", { stage: "REFUNDED" }],
  ["a payment that does not match", { stage: "UNCONFIRMED", failureCode: "MISMATCH" }],
];

describe("the question that is not asked", () => {
  it.each(NEVER_ASKED)("is the one about %s", async (_name, data) => {
    const stand = await createOrderStand(ids);
    const { order, secret } = await openOrder(stand);
    const changed = await changeOrder(order.id, data);

    await stand.orders.askBank(secret);

    expect(stand.payment.countCalls("fetchPurchase")).toBe(0);
    expect(await readOrder(order.id)).toMatchObject({
      stage: changed.stage,
      failureCode: changed.failureCode,
    });
  });

  it("is the one about a paid order whose program is given", async () => {
    const stand = await createOrderStand(ids);
    const { secret } = await buyAsStranger(stand);
    const before = [...stand.payment.calls];

    stand.clock.advance(MS_PER_MINUTE);
    await stand.orders.askBank(secret);

    expect(stand.payment.calls).toEqual(before);
  });
});

describe("a question about a paid order whose program is not given yet", () => {
  it("gives the program", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);
    const [plan] = stand.onSale.plans;
    const refusal = await refuseWrites({
      table: "lms_plan_enrollments",
      column: "planId",
      value: plan?.id ?? "",
    });

    try {
      payPage(stand, opened);
      await Promise.allSettled([tellOrder(stand, opened)]);
      expect(await refusal.countRefused()).toBeGreaterThan(0);
    } finally {
      await refusal.allow();
    }

    expect(await readPurchase(opened.order.id)).toMatchObject({ stage: "PAID", deliveredAt: null });

    stand.clock.advance(MS_PER_MINUTE);
    await stand.orders.askBank(opened.secret);

    const account = await readAccount(opened.email);

    expect(await listLiveEnrollments(account.id)).toMatchObject([{ planId: plan?.id }]);
    expect(await readPurchase(opened.order.id)).toMatchObject({ deliveredAt: expect.any(Date) });
    expect(await listTransactions(account.id)).toHaveLength(1);
  });
});

describe("a question that the bank does not answer", () => {
  it("does not throw, leaves the state as it was and logs the order's id without the secret or the buyer", async () => {
    const stand = await createOrderStand(ids);
    const email = newEmail();
    const { order, secret } = await openOrder(stand, { email });

    failReads(stand, new TimeoutError("monobank did not answer in time"));

    await expect(stand.orders.askBank(secret)).resolves.toBeUndefined();
    expect(await readOrder(order.id)).toMatchObject({ stage: "OPEN", failureCode: null });

    const failures = observers.linesOf("billing.order.question_failed");
    const everything = textOf([observers.lines, observers.reports]);

    expect(failures).toMatchObject([{ level: "warn" }]);
    expect(textOf(failures)).toContain(order.id);

    for (const kept of [secret, email, BUYER_NAME]) {
      expect(everything).not.toContain(kept);
    }
  });
});
