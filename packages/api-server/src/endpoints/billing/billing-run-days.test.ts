import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  isOpenAt,
  listRenewalPayments,
  listRenewals,
  payCharges,
  readRow,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { failInvoice, payInvoice } from "../../test/fake-payment";
import {
  createPurchaseStand,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  after,
  createRenewingSubscription,
  createSubscriber,
  GRACE_MS,
  NEXT_PERIOD_END,
  PERIOD_END,
  REPEAT_MS,
} from "../../test/renewal-fixtures";

const ONE_DAY = { periodCount: 1, periodUnit: "DAY" as const };
const LONG_TEST_MS = 180_000;
const LATE_MS = 5 * MS_PER_MINUTE;
const HOURS_OF_A_DAY = 24;
const HOURS_OF_THREE_DAYS = 72;
const HOURS_OF_THE_OUTAGE = 60;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createOneDayTariff = async (endsAt: Date): Promise<PurchaseStand> => {
  const stand = await createPurchaseStand(ids);

  stand.clock.set(endsAt);
  await createRenewingSubscription(stand, { purchase: ONE_DAY });

  return stand;
};

const runUntil = async (stand: PurchaseStand, end: Date): Promise<void> => {
  while (stand.clock.now() < end) {
    await runOf(stand);
    stand.clock.advance(MS_PER_HOUR);
  }
};

const recordChargeInstants = (stand: PurchaseStand, answers: (string | null)[]): Date[] => {
  const instants: Date[] = [];

  stand.payment.hooks.onCharge = async (invoice, index) => {
    const now = stand.clock.now();
    const failureCode = answers[index] ?? null;

    instants.push(now);

    if (failureCode === null) {
      payInvoice(invoice, now);
    } else {
      failInvoice(invoice, now, failureCode);
    }
  };

  return instants;
};

describe("a one-day tariff over seven days of hourly runs", () => {
  it.each([
    [
      "the spring change",
      [
        "2027-03-25T08:20:00.000Z",
        "2027-03-26T08:20:00.000Z",
        "2027-03-27T08:20:00.000Z",
        "2027-03-28T07:20:00.000Z",
        "2027-03-29T07:20:00.000Z",
        "2027-03-30T07:20:00.000Z",
        "2027-03-31T07:20:00.000Z",
        "2027-04-01T07:20:00.000Z",
      ],
    ],
    [
      "the autumn change",
      [
        "2027-10-28T07:20:00.000Z",
        "2027-10-29T07:20:00.000Z",
        "2027-10-30T07:20:00.000Z",
        "2027-10-31T08:20:00.000Z",
        "2027-11-01T08:20:00.000Z",
        "2027-11-02T08:20:00.000Z",
        "2027-11-03T08:20:00.000Z",
        "2027-11-04T08:20:00.000Z",
      ],
    ],
  ])(
    "is paid seven times without a gap or an overlap across %s",
    async (_name, edges) => {
      const instants = edges.map((edge) => new Date(edge));
      const [oldEnd = PERIOD_END] = instants;
      const lastEnd = instants.at(-1) ?? PERIOD_END;
      const stand = await createOneDayTariff(oldEnd);

      stand.clock.advance(40 * MS_PER_MINUTE);
      payCharges(stand);
      await runUntil(stand, lastEnd);

      const periods = (await listRenewalPayments(stand)).map(({ periodStart, periodEnd }) => [
        periodStart,
        periodEnd,
      ]);

      expect(periods).toEqual(
        instants.slice(1).map((periodEnd, place) => [instants[place], periodEnd]),
      );
      expect(countCharges(stand)).toBe(edges.length - 1);
    },
    LONG_TEST_MS,
  );

  it("starts at the repeat when the day it owed was over before the repeat was paid", async () => {
    const oldEnd = new Date("2027-03-27T08:00:00.000Z");
    const stand = await createOneDayTariff(oldEnd);
    const charges = recordChargeInstants(stand, [DECLINED_BY_BANK]);

    stand.clock.advance(LATE_MS);
    await runUntil(stand, new Date("2027-03-28T09:00:00.000Z"));

    expect(charges).toEqual([
      new Date("2027-03-27T08:05:00.000Z"),
      new Date("2027-03-28T08:05:00.000Z"),
    ]);
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      currentPeriodStart: new Date("2027-03-28T08:05:00.000Z"),
      currentPeriodEnd: new Date("2027-03-29T08:05:00.000Z"),
    });
  });
});

describe("a declined subscription under hourly runs", () => {
  const declinedAt = after(PERIOD_END, LATE_MS);
  const repeatedAt = after(declinedAt, REPEAT_MS);

  it("is repeated once a day later and goes on from the old end when that is paid", async () => {
    const { stand } = await createSubscriber(ids);
    const charges = recordChargeInstants(stand, [DECLINED_BY_BANK]);

    stand.clock.advance(LATE_MS);
    await runOf(stand);
    expect(await readRow(stand)).toMatchObject({
      status: "PAST_DUE",
      graceEndsAt: after(declinedAt, GRACE_MS),
    });

    await runHourly(stand, HOURS_OF_THREE_DAYS);
    expect(charges).toEqual([declinedAt, repeatedAt]);
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      currentPeriodStart: PERIOD_END,
      currentPeriodEnd: NEXT_PERIOD_END,
      graceEndsAt: null,
    });
  });

  it("ends 48 hours after the first decline when the repeat is declined, and is left alone", async () => {
    const { stand } = await createSubscriber(ids);
    const charges = recordChargeInstants(stand, [DECLINED_BY_BANK, DECLINED_BY_BANK]);
    const graceEndsAt = after(declinedAt, GRACE_MS);

    stand.clock.advance(LATE_MS);
    await runOf(stand);
    await runHourly(stand, HOURS_OF_A_DAY);
    expect(charges).toEqual([declinedAt, repeatedAt]);
    expect(await readRow(stand)).toMatchObject({ status: "PAST_DUE", graceEndsAt });

    await runHourly(stand, HOURS_OF_A_DAY - 1);
    expect(isOpenAt(await readRow(stand), stand.clock.now())).toBe(true);

    await runHourly(stand, 1);
    expect(await readRow(stand)).toMatchObject({
      status: "EXPIRED",
      endedAt: graceEndsAt,
      cardToken: null,
    });

    await runHourly(stand, HOURS_OF_THREE_DAYS);
    expect(charges).toEqual([declinedAt, repeatedAt]);
    expect(await listRenewals(stand)).toHaveLength(2);
  });
});

describe("a run after an outage of ours of 60 hours", () => {
  const paidAt = after(PERIOD_END, HOURS_OF_THE_OUTAGE * MS_PER_HOUR);

  it.each([
    ["a four-week tariff", {}, new Date("2027-04-09T23:00:00.000Z")],
    ["a one-day tariff that missed three periods", ONE_DAY, new Date("2027-03-14T00:00:00.000Z")],
  ])("charges once and starts at the payment: %s", async (_name, purchase, nextEnd) => {
    const { stand } = await createSubscriber(ids, { purchase });

    payCharges(stand);
    stand.clock.set(paidAt);
    expect(isOpenAt(await readRow(stand), stand.clock.now())).toBe(true);

    await runOf(stand);
    await runHourly(stand, HOURS_OF_A_DAY - 1);

    expect(countCharges(stand)).toBe(1);
    expect(await listRenewalPayments(stand)).toMatchObject([
      { periodStart: paidAt, periodEnd: nextEnd },
    ]);
    expect(await readRow(stand)).toMatchObject({ status: "ACTIVE", currentPeriodStart: paidAt });
  });
});
