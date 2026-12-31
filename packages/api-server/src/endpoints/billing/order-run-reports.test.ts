import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { errorEventsOf, runOf } from "../../test/billing-run-fixtures";
import { cleanupOrderFixtures, createOrderStand, type OrderStand } from "../../test/order-fixtures";
import { createCrowdOfOrders } from "../../test/order-flows";
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND } from "../../test/purchase-stand";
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

const createExpired = async (stand: OrderStand, agesMs: number[]): Promise<void> => {
  const orders = await createCrowdOfOrders(
    stand,
    agesMs.map((ageMs) => after(stand.clock.now(), -ageMs)),
  );

  for (const { invoice } of orders) {
    invoice.status = "EXPIRED";
  }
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
      observers.lines.length = 0;
      await runOf(stand);
      told.push(errorEventsOf(observers));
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
