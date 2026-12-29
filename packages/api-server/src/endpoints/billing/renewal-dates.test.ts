import { type PeriodUnit } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type BillingFixtureIds,
  cleanupBillingFixtures,
  createBillingFixtureIds,
} from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { listRenewalPayments, payCharges, readRow, renew } from "../../test/billing-run-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  after,
  createRenewingSubscription,
  createSubscriber,
  GRACE_MS,
  NEXT_PERIOD_END,
  PERIOD_END,
} from "../../test/renewal-fixtures";

const ONE_DAY = { periodCount: 1, periodUnit: "DAY" as const };
const FOUR_WEEKS = { periodCount: 4, periodUnit: "WEEK" as const };

type Terms = { periodCount: number; periodUnit: PeriodUnit };

const ids: BillingFixtureIds = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const expectPeriod = async (stand: PurchaseStand, start: Date, end: Date): Promise<void> => {
  expect(await renew(stand)).toEqual({ kind: "PAID" });
  expect(await readRow(stand)).toMatchObject({
    status: "ACTIVE",
    autoRenew: true,
    currentPeriodStart: start,
    currentPeriodEnd: end,
    graceEndsAt: null,
    endedAt: null,
    nextChargeAt: null,
  });
  expect(await listRenewalPayments(stand)).toMatchObject([{ periodStart: start, periodEnd: end }]);
};

describe("a renewal of an open row", () => {
  it.each([
    ["at the end of the period", 0],
    ["an hour later", MS_PER_HOUR],
    ["exactly 48 hours later", GRACE_MS],
  ])("continues from the old end when it is paid %s", async (_name, lateMs) => {
    const { stand } = await createSubscriber(ids);

    stand.clock.advance(lateMs);
    payCharges(stand);

    await expectPeriod(stand, PERIOD_END, NEXT_PERIOD_END);
  });

  it("starts at the payment when it is paid a millisecond later than 48 hours", async () => {
    const { stand } = await createSubscriber(ids);

    stand.clock.advance(GRACE_MS + 1);
    payCharges(stand);

    await expectPeriod(
      stand,
      new Date("2027-03-12T12:00:00.001Z"),
      new Date("2027-04-09T11:00:00.001Z"),
    );
  });
});

describe("a repeat that is paid in the grace", () => {
  it.each([
    ["an hour", MS_PER_HOUR],
    ["exactly 48 hours", GRACE_MS],
  ])(
    "continues from the old end when the first decline came %s after it",
    async (_name, declinedAfterMs) => {
      const stand = await createPurchaseStand(ids);
      const declinedAt = after(PERIOD_END, declinedAfterMs);

      stand.clock.set(after(declinedAt, MS_PER_DAY));
      await createRenewingSubscription(stand, {
        form: "in-grace",
        endsAt: PERIOD_END,
        subscription: {
          graceEndsAt: after(declinedAt, GRACE_MS),
          nextChargeAt: after(declinedAt, MS_PER_DAY),
        },
      });
      payCharges(stand);

      await expectPeriod(stand, PERIOD_END, NEXT_PERIOD_END);
    },
  );

  it("starts at the payment when the first decline came later than 48 hours after it", async () => {
    const stand = await createPurchaseStand(ids);
    const declinedAt = after(PERIOD_END, GRACE_MS + 1);

    stand.clock.set(new Date("2027-03-13T12:30:00.000Z"));
    await createRenewingSubscription(stand, {
      form: "in-grace",
      endsAt: PERIOD_END,
      subscription: { graceEndsAt: after(declinedAt, GRACE_MS), nextChargeAt: null },
    });
    payCharges(stand);

    await expectPeriod(
      stand,
      new Date("2027-03-13T12:30:00.000Z"),
      new Date("2027-04-10T11:30:00.000Z"),
    );
  });
});

const createOneDayGrace = async (declinedAt: Date, now: Date): Promise<PurchaseStand> => {
  const stand = await createPurchaseStand(ids);

  stand.clock.set(now);
  await createRenewingSubscription(stand, {
    form: "in-grace",
    endsAt: new Date("2027-03-27T08:00:00.000Z"),
    subscription: { graceEndsAt: after(declinedAt, GRACE_MS), nextChargeAt: null },
    purchase: ONE_DAY,
  });
  payCharges(stand);

  return stand;
};

describe("a one-day tariff paid in the grace", () => {
  it.each([
    [
      "one millisecond before the day it owes is over",
      "2027-03-28T06:59:59.999Z",
      "2027-03-27T08:00:00.000Z",
      "2027-03-28T07:00:00.000Z",
    ],
    [
      "at the instant the day it owes is over",
      "2027-03-28T07:00:00.000Z",
      "2027-03-28T07:00:00.000Z",
      "2027-03-29T07:00:00.000Z",
    ],
    [
      "after the day it owes is over",
      "2027-03-28T09:00:00.000Z",
      "2027-03-28T09:00:00.000Z",
      "2027-03-29T09:00:00.000Z",
    ],
  ])("never buys a period that is over: %s", async (_name, paidAt, start, end) => {
    const stand = await createOneDayGrace(new Date("2027-03-27T08:05:00.000Z"), new Date(paidAt));

    await expectPeriod(stand, new Date(start), new Date(end));
  });
});

describe("a renewal across a change of the clocks", () => {
  it.each<[string, Terms, string, string]>([
    [
      "four weeks into summer time",
      FOUR_WEEKS,
      "2027-03-01T08:00:00.000Z",
      "2027-03-29T07:00:00.000Z",
    ],
    [
      "four weeks into winter time",
      FOUR_WEEKS,
      "2027-10-04T07:00:00.000Z",
      "2027-11-01T08:00:00.000Z",
    ],
    [
      "one day across the spring change",
      ONE_DAY,
      "2027-03-27T08:00:00.000Z",
      "2027-03-28T07:00:00.000Z",
    ],
    [
      "one day across the autumn change",
      ONE_DAY,
      "2027-10-30T07:00:00.000Z",
      "2027-10-31T08:00:00.000Z",
    ],
    ["one day after the change", ONE_DAY, "2027-03-28T07:00:00.000Z", "2027-03-29T07:00:00.000Z"],
  ])("keeps the hour of Kyiv: %s", async (_name, terms, oldEnd, newEnd) => {
    const stand = await createPurchaseStand(ids);

    stand.clock.set(new Date(oldEnd));
    await createRenewingSubscription(stand, { purchase: terms });
    payCharges(stand);

    await expectPeriod(stand, new Date(oldEnd), new Date(newEnd));
  });
});
