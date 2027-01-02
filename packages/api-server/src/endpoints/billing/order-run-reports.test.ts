import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { prisma } from "../../db/client";
import { failReadsOf } from "../../test/billing-fault-fixtures";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { errorEventsOf, runOf } from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { lostConnection } from "../../test/lost-connection";
import {
  cleanupOrderFixtures,
  createOrderStand,
  type OrderStand,
  readOrder,
} from "../../test/order-fixtures";
import {
  createCrowdOfOrders,
  type CrowdOrder,
  type OpenedOrder,
  openOrder,
  payPage,
} from "../../test/order-flows";
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { after } from "../../test/renewal-fixtures";

const QUESTION_FAILED = "billing.order.question_failed";
const PROVIDER_UNAVAILABLE = "billing.run.provider_unavailable";
const ORDERS_LEFT = "billing.run.orders_left";
const OLD_MS = MS_PER_DAY + 2 * MS_PER_HOUR;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const createExpired = async (stand: OrderStand, agesMs: number[]): Promise<CrowdOrder[]> => {
  const orders = await createCrowdOfOrders(
    stand,
    agesMs.map((ageMs) => after(stand.clock.now(), -ageMs)),
  );

  for (const { invoice } of orders) {
    invoice.status = "EXPIRED";
  }

  return orders;
};

const errorsOfRun = async (stand: OrderStand): Promise<string[]> => {
  observers.lines.length = 0;
  await runOf(stand);

  return errorEventsOf(observers);
};

const silenceBank = ({ payment }: OrderStand): void => {
  payment.hooks.beforeFetch = async () => {
    throw new TimeoutError("monobank did not answer in time");
  };
};

describe("a question that fails about an order a day past its hour", () => {
  it("is reported once a day", async () => {
    const stand = await createOrderStand(ids);
    const told: string[][] = [];

    await createExpired(stand, [OLD_MS]);
    silenceBank(stand);

    for (const hours of [0, 1, 22, 1, 1]) {
      stand.clock.advance(hours * MS_PER_HOUR);
      told.push(await errorsOfRun(stand));
    }

    expect(told).toEqual([[QUESTION_FAILED], [], [QUESTION_FAILED], [], []]);
    expect(observers.reports).toHaveLength(2);
  });

  it("is not told beside the outage that the run tells of", async () => {
    const stand = await createOrderStand(ids);

    await createExpired(stand, [OLD_MS, 2 * MS_PER_HOUR]);
    silenceBank(stand);

    expect((await runOf(stand)).orders).toEqual({ done: 0, failed: 2, stoppedBy: "OUTAGE" });
    expect(errorEventsOf(observers)).toEqual([PROVIDER_UNAVAILABLE]);
  });
});

const agesOf = (count: number): number[] =>
  Array.from({ length: count }, (_, place) => 20 * MS_PER_HOUR - place * MS_PER_MINUTE);

const STOPS: [name: "LIMIT" | "TIME", count: number, msPerAnswer: number][] = [
  ["LIMIT", 51, 0],
  ["TIME", 3, 16 * MS_PER_SECOND],
];

describe("a run that leaves orders unasked", () => {
  it.each(STOPS)("says so when it is stopped by %s, and only then", async (...stop) => {
    const [stoppedBy, count, msPerAnswer] = stop;
    const stand = await createOrderStand(ids);

    await createExpired(stand, agesOf(count));
    stand.payment.hooks.beforeFetch = async () => stand.clock.advance(msPerAnswer);

    expect((await runOf(stand)).orders).toMatchObject({ failed: 0, stoppedBy });
    expect(errorEventsOf(observers)).toEqual([ORDERS_LEFT]);
    expect((await runOf(stand)).orders).toEqual({ done: 1, failed: 0, stoppedBy: null });
    expect(errorEventsOf(observers)).toEqual([ORDERS_LEFT]);
  });
});

type Fail = (order: OpenedOrder) => Promise<() => Promise<void>>;

const refusePurchase: Fail = async ({ order: { id } }) =>
  (await refuseWrites({ table: "app_purchases", column: "id", value: id })).allow;

const loseConnection: Fail = async () => {
  vi.spyOn(prisma.purchaseOrder, "findUnique").mockRejectedValue(lostConnection());

  return async () => undefined;
};

const FAILURES: [name: string, fail: Fail][] = [
  ["cannot be recorded", refusePurchase],
  ["cannot be read", loseConnection],
];

const openPaid = async (stand: OrderStand): Promise<{ opened: OpenedOrder; dayAfter: Date }> => {
  const opened = await openOrder(stand);

  payPage(stand, opened);

  return { opened, dayAfter: after(opened.order.createdAt, MS_PER_HOUR + MS_PER_DAY) };
};

describe("a paid order that no question settles", () => {
  it.each(FAILURES)(
    "is reported once a day from a day past its hour: it %s",
    async (...failure) => {
      const [, fail] = failure;
      const stand = await createOrderStand(ids);
      const { opened, dayAfter } = await openPaid(stand);
      const told: string[][] = [];
      const allow = await fail(opened);

      try {
        for (const minutes of [-1, 1, 61, 24 * 60 - 1, 24 * 60 + 1]) {
          stand.clock.set(after(dayAfter, minutes * MS_PER_MINUTE));
          told.push(await errorsOfRun(stand));
        }
      } finally {
        await allow();
      }

      expect(told).toEqual([[], [QUESTION_FAILED], [], [], [QUESTION_FAILED]]);
    },
  );

  it("is reported once a day also when the buyer looks a minute before each run", async () => {
    const stand = await createOrderStand(ids);
    const { opened, dayAfter } = await openPaid(stand);
    const allow = await refusePurchase(opened);

    stand.clock.set(after(dayAfter, -30 * MS_PER_MINUTE));

    try {
      for (let hour = 0; hour < 26; hour += 1) {
        await stand.orders.askBank(opened.secret);
        stand.clock.advance(MS_PER_MINUTE);
        await runOf(stand);
        stand.clock.advance(59 * MS_PER_MINUTE);
      }
    } finally {
      await allow();
    }

    expect(errorEventsOf(observers)).toEqual([QUESTION_FAILED, QUESTION_FAILED]);
  });
});

describe("an order within its first day on which the bank keeps failing", () => {
  it("does not hold back a younger paid one", async () => {
    const stand = await createOrderStand(ids);
    const [failing, paid] = await createExpired(stand, [3 * MS_PER_HOUR, 2 * MS_PER_HOUR]);

    if (failing === undefined || paid === undefined) {
      throw new Error("no orders were created");
    }

    payInvoice(paid.invoice, stand.clock.now());
    failReadsOf(stand, failing.invoice, new TimeoutError("monobank did not answer in time"));
    await runOf(stand);
    stand.clock.advance(MS_PER_HOUR);
    await runOf(stand);

    expect(await readOrder(paid.id)).toMatchObject({ stage: "PAID" });
  });
});
