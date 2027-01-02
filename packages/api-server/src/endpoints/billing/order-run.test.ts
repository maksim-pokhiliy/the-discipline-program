import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { countCharges, errorOfReply, runHourly, runOf } from "../../test/billing-run-fixtures";
import { createFakeEmail } from "../../test/fake-email";
import { payInvoice } from "../../test/fake-payment";
import {
  changeOrder,
  cleanupOrderFixtures,
  createOrderStand,
  findAccount,
  fourWeeksAfter,
  listPurchasesFor,
  type OrderStand,
  readAccount,
  readOrder,
} from "../../test/order-fixtures";
import { createCrowdOfOrders, type CrowdOrder, openOrder } from "../../test/order-flows";
import { createOwedEmail } from "../../test/owed-email-fixtures";
import {
  createInvoicedPurchase,
  listLiveEnrollments,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import {
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  MS_PER_SECOND,
  PURCHASE_NOW,
} from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

const PAST_THE_HOUR_MS = MS_PER_HOUR + 30 * MS_PER_SECOND;
const NO_END = "billing.order.page_without_end";
const NOTHING_DONE = { done: 0, failed: 0 };

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const ago = ({ clock }: OrderStand, ms: number): Date => after(clock.now(), -ms);

const createCrowdAged = (stand: OrderStand, agesMs: number[]): Promise<CrowdOrder[]> =>
  createCrowdOfOrders(
    stand,
    agesMs.map((ageMs) => ago(stand, ageMs)),
  );

const askedRefsOf = ({ payment }: OrderStand): string[] =>
  payment.calls.filter(({ method }) => method === "fetchPurchase").map(({ subject }) => subject);

const refsOf = (orders: CrowdOrder[]): string[] => orders.map(({ invoice }) => invoice.providerRef);

const stagesOf = async (orders: CrowdOrder[]): Promise<string[]> =>
  (await Promise.all(orders.map(({ id }) => readOrder(id)))).map(({ stage }) => stage);

describe("the hourly run and an order that was paid and whose message never came", () => {
  it("makes the account, the purchase, the period and the letter 30 seconds after the hour of the page", async () => {
    const stand = await createOrderStand(ids);
    const mail = createFakeEmail();
    const [order] = await createCrowdAged(stand, [PAST_THE_HOUR_MS]);

    if (order === undefined) {
      throw new Error("no order was created");
    }

    const paidAt = ago(stand, MS_PER_HOUR / 2);

    payInvoice(order.invoice, paidAt);

    const report = await runOf(stand, mail);
    const account = await findAccount(order.email);

    expect(report.orders).toEqual({ done: 1, failed: 0, stoppedBy: null });
    expect(await readOrder(order.id)).toMatchObject({ stage: "PAID", isAccountOpened: true });
    expect(await listPurchasesFor(stand)).toMatchObject([
      { id: order.id, userId: account?.id, stage: "PAID" },
    ]);
    expect(await readSubscriptionTo(account?.id ?? "", stand.onSale)).toMatchObject({
      currentPeriodEnd: fourWeeksAfter(paidAt),
    });
    expect(await listLiveEnrollments(account?.id ?? "")).toHaveLength(1);
    expect(mail.sent).toMatchObject([{ to: { email: order.email } }]);
  });

  it("is not asked about before, unless a message about its money is unfinished", async () => {
    const stand = await createOrderStand(ids);
    const [older, waiting] = [await openOrder(stand), await openOrder(stand)];

    payInvoice(waiting.invoice, stand.clock.now());
    await loseMessage(stand, waiting.invoice);
    stand.payment.calls.length = 0;

    await runOf(stand);

    expect(askedRefsOf(stand)).toEqual([waiting.invoice.providerRef]);
    expect(await readAccount(waiting.email)).toMatchObject({ role: "ATHLETE" });
    expect(await readOrder(older.order.id)).toEqual(older.order);
  });

  it("is asked before older ones when a message about its money is unfinished", async () => {
    const stand = await createOrderStand(ids);
    const older = await createCrowdAged(stand, [5 * MS_PER_HOUR, 4 * MS_PER_HOUR]);
    const waiting = await openOrder(stand);

    payInvoice(waiting.invoice, stand.clock.now());
    await loseMessage(stand, waiting.invoice);
    stand.payment.calls.length = 0;

    await runOf(stand);

    expect(askedRefsOf(stand)).toEqual([waiting.invoice.providerRef, ...refsOf(older)]);
  });
});

describe("the hourly run and an order nobody paid", () => {
  it("closes it", async () => {
    const stand = await createOrderStand(ids);
    const orders = await createCrowdAged(stand, [PAST_THE_HOUR_MS]);

    for (const { invoice } of orders) {
      invoice.status = "EXPIRED";
    }

    const report = await runOf(stand);

    expect(report.orders).toMatchObject({ done: 1, failed: 0 });
    expect(await stagesOf(orders)).toEqual(["CLOSED"]);
    expect(await listPurchasesFor(stand)).toEqual([]);
  });

  it("leaves it to a person a day after its hour when the bank names no end, and tells it once", async () => {
    const stand = await createOrderStand(ids);
    const [order] = await createCrowdAged(stand, [MS_PER_DAY + MS_PER_HOUR + MS_PER_MINUTE]);

    await runHourly(stand, 30);

    expect(await readOrder(order?.id ?? "")).toMatchObject({
      stage: "UNCONFIRMED",
      failureCode: "NO_END",
    });
    expect(observers.linesOf(NO_END)).toHaveLength(1);
    expect(await findAccount(order?.email ?? "")).toBeNull();
  });

  it("keeps it open while its day is not over", async () => {
    const stand = await createOrderStand(ids);
    const orders = await createCrowdAged(stand, [MS_PER_DAY]);

    await runOf(stand);

    expect(askedRefsOf(stand)).toEqual(refsOf(orders));
    expect(await stagesOf(orders)).toEqual(["OPEN"]);
    expect(observers.linesOf(NO_END)).toEqual([]);
  });
});

const NEVER_ASKED: [name: string, data: Parameters<typeof changeOrder>[1]][] = [
  ["a claim without a page", { stage: "CLAIMED", providerRef: null }],
  ["one that waits for its holder", { stage: "SIGN_IN", providerRef: null }],
  ["a closed one", { stage: "CLOSED" }],
  ["a refunded one", { stage: "REFUNDED" }],
  ["a paid one", { stage: "PAID" }],
  ["a mismatched one", { stage: "UNCONFIRMED", failureCode: "MISMATCH" }],
];

describe("the orders the hourly run asks about", () => {
  it("are not those without a doubt: an open one beside them is the only one", async () => {
    const stand = await createOrderStand(ids);
    const orders = await createCrowdAged(
      stand,
      [...NEVER_ASKED, null].map(() => 2 * MS_PER_HOUR),
    );
    const open = orders.slice(NEVER_ASKED.length);

    for (const [place, [, data]] of NEVER_ASKED.entries()) {
      await changeOrder(orders[place]?.id ?? "", data);
    }

    await runOf(stand);

    expect(askedRefsOf(stand)).toEqual(refsOf(open));
  });

  it("are asked once in 23 hours when their page has no end, for 30 days", async () => {
    const stand = await createOrderStand(ids);
    const orders = await createCrowdAged(stand, [2 * MS_PER_DAY, 29 * MS_PER_DAY, 32 * MS_PER_DAY]);
    const [young, old] = refsOf(orders);

    for (const { id } of orders) {
      await changeOrder(id, { stage: "UNCONFIRMED", failureCode: "NO_END" });
    }

    await runOf(stand);
    expect([...askedRefsOf(stand)].sort()).toEqual([young, old].sort());

    stand.clock.advance(MS_PER_MINUTE);
    await runHourly(stand, 22);
    expect(askedRefsOf(stand)).toHaveLength(2);

    await runHourly(stand, 1);
    expect(askedRefsOf(stand)).toHaveLength(4);
  });

  it("are 50 at most, the oldest first, and the rest wait for the next run", async () => {
    const stand = await createOrderStand(ids);
    const orders = await createCrowdAged(
      stand,
      Array.from({ length: 53 }, (_, place) => 20 * MS_PER_HOUR - place * MS_PER_MINUTE),
    );

    for (const { invoice } of orders) {
      invoice.status = "EXPIRED";
    }

    const first = await runOf(stand);

    expect(first.orders).toMatchObject({ done: 50 });
    expect(askedRefsOf(stand)).toEqual(refsOf(orders.slice(0, 50)));

    const second = await runOf(stand);

    expect(second.orders).toMatchObject({ done: 3 });
    expect(new Set(await stagesOf(orders))).toEqual(new Set(["CLOSED"]));
  });

  it("are asked for 30 seconds at most", async () => {
    const stand = await createOrderStand(ids);
    const orders = await createCrowdAged(
      stand,
      Array.from({ length: 6 }, (_, place) => 20 * MS_PER_HOUR - place * MS_PER_MINUTE),
    );

    for (const { invoice } of orders) {
      invoice.status = "EXPIRED";
    }

    stand.payment.hooks.beforeFetch = async () => {
      stand.clock.advance(10 * MS_PER_SECOND);
    };

    const report = await runOf(stand);

    expect(report.orders).toMatchObject({ done: 3, failed: 0 });
    expect(await stagesOf(orders)).toEqual(["CLOSED", "CLOSED", "CLOSED", "OPEN", "OPEN", "OPEN"]);
  });
});

describe("the orders that strangers left behind", () => {
  it("do not change which purchases are asked about, and nothing is charged or opened for them", async () => {
    const stand = await createOrderStand(ids);
    const { purchase, invoice } = await createInvoicedPurchase(stand, {
      createdAt: ago(stand, 3 * MS_PER_HOUR),
      expiresAt: ago(stand, 2 * MS_PER_HOUR),
    });
    const crowd = await createCrowdAged(
      stand,
      Array.from({ length: 200 }, (_, place) => 20 * MS_PER_HOUR - place * MS_PER_SECOND),
    );

    payInvoice(invoice, stand.clock.now());

    const report = await runOf(stand);

    expect(report.orders).toMatchObject({ done: 50 });
    expect(report.questions).toEqual({ done: 1, failed: 0, stoppedBy: null });
    expect(askedRefsOf(stand).slice(0, 2)).toEqual([purchase.providerRef, refsOf(crowd)[0]]);
    expect(countCharges(stand)).toBe(0);
    expect(stand.payment.countCalls("createPurchase")).toBe(0);
    expect(await listPurchasesFor(stand)).toMatchObject([{ id: purchase.id, stage: "PAID" }]);
  });

  it("are not asked about in a run whose earlier list monobank stopped", async () => {
    const stand = await createOrderStand(ids);
    const { purchase } = await createInvoicedPurchase(stand, {
      createdAt: ago(stand, 3 * MS_PER_HOUR),
      expiresAt: ago(stand, 2 * MS_PER_HOUR),
    });
    const crowd = await createCrowdAged(stand, [5 * MS_PER_HOUR]);

    stand.payment.hooks.beforeFetch = async () => {
      throw new TimeoutError("monobank did not answer in time");
    };

    const stopped = await runOf(stand);

    expect(stopped.questions).toMatchObject({ stoppedBy: "OUTAGE" });
    expect(askedRefsOf(stand)).toEqual([purchase.providerRef]);

    stand.payment.hooks.beforeFetch = undefined;

    const next = await runOf(stand);

    expect(stopped.orders).toMatchObject(NOTHING_DONE);
    expect(next.orders).toMatchObject({ done: 1 });
    expect(askedRefsOf(stand).at(-1)).toBe(refsOf(crowd)[0]);
  });
});

describe("one order that fails in the hourly run", () => {
  it("stops neither the others nor the letters", async () => {
    const stand = await createOrderStand(ids);
    const mail = createFakeEmail();
    const orders = await createCrowdAged(
      stand,
      [6, 5, 4].map((hours) => hours * MS_PER_HOUR),
    );
    const owed = await createOwedEmail(ids, "ACTIVE", { onSale: stand.onSale });
    const rejection = await errorOfReply(400);

    for (const { invoice } of orders) {
      invoice.status = "EXPIRED";
    }

    stand.payment.hooks.beforeFetch = async (_invoice, index) => {
      if (index === 0) {
        throw rejection;
      }
    };

    const report = await runOf(stand, mail);

    expect(report.orders).toMatchObject({ done: 2, failed: 1 });
    expect(await stagesOf(orders)).toEqual(["OPEN", "CLOSED", "CLOSED"]);
    expect(mail.sent.map(({ idempotencyKey }) => idempotencyKey)).toEqual([owed.email.eventKey]);
  });
});

describe("a page without an end that is paid after all", () => {
  it("becomes a purchase at the next question", async () => {
    const stand = await createOrderStand(ids);
    const [order] = await createCrowdOfOrders(stand, [after(PURCHASE_NOW, -3 * MS_PER_DAY)]);

    if (order === undefined) {
      throw new Error("no order was created");
    }

    await changeOrder(order.id, { stage: "UNCONFIRMED", failureCode: "NO_END" });
    payInvoice(order.invoice, stand.clock.now());
    await runOf(stand);

    expect(await readOrder(order.id)).toMatchObject({ stage: "PAID", purchaseId: order.id });
    expect(await findAccount(order.email)).toMatchObject({ role: "ATHLETE" });
  });
});
