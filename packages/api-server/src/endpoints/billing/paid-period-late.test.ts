import { describe, expect, it } from "vitest";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";
import { type Period, PeriodUnit } from "@repo/contracts/common";

import {
  buildState,
  canceledAt,
  expiredAfterCancelAt,
  fourWeeksAfter,
  PERIOD_END,
  PERIOD_START,
  RENEWING,
  shifted,
} from "./__fixtures__/subscription-states";
import { type AppliedPayment, applyPayment, type Payment } from "./paid-period";
import { type SubscriptionState } from "./subscription-state-machine.types";

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const GRACE_MS = 48 * MS_PER_HOUR;

const FOUR_WEEKS: Period = { periodCount: 4, periodUnit: PeriodUnit.WEEK };
const ONE_DAY: Period = { periodCount: 1, periodUnit: PeriodUnit.DAY };

const CANCEL_IN_GRACE = shifted(PERIOD_END, 30 * MS_PER_HOUR);
const PAID_BEFORE_THE_CANCEL = shifted(PERIOD_END, 26 * MS_PER_HOUR);
const JUST_TOO_LATE = shifted(PERIOD_END, GRACE_MS + 1);

const dayAfter = (instant: Date): Date => shifted(instant, 24 * MS_PER_HOUR);

const endOf = (start: Date, { periodUnit }: Period): Date =>
  periodUnit === PeriodUnit.DAY ? dayAfter(start) : fourWeeksAfter(start);

const periodOf = (
  periodStart: Date,
  periodEnd: Date,
  next: Partial<SubscriptionState> = {},
): AppliedPayment => ({
  next: buildState({ currentPeriodStart: periodStart, currentPeriodEnd: periodEnd, ...next }),
  periodStart,
  periodEnd,
});

const pastDueSince = (declinedAt: Date, end = PERIOD_END): SubscriptionState =>
  buildState({
    status: SubscriptionStatus.PAST_DUE,
    currentPeriodEnd: end,
    graceEndsAt: shifted(declinedAt, GRACE_MS),
  });

const expiredByGraceSince = (declinedAt: Date): SubscriptionState =>
  buildState({ status: SubscriptionStatus.EXPIRED, endedAt: shifted(declinedAt, GRACE_MS) });

const renewalAt = (paidAt: Date, period: Period): Payment => ({ kind: "renewal", paidAt, period });

const purchaseAt = (paidAt: Date, period: Period, autoRenew: boolean): Payment => ({
  kind: "purchase",
  paidAt,
  period,
  autoRenew,
});

type PaymentForm = [
  name: string,
  autoRenewAfter: boolean,
  payAt: (paidAt: Date, period: Period) => Payment,
];

const PAYMENT_FORMS: PaymentForm[] = [
  ["a renewal", true, renewalAt],
  ["an auto-renewing purchase", true, (paidAt, period) => purchaseAt(paidAt, period, true)],
  ["a one-period purchase", false, (paidAt, period) => purchaseAt(paidAt, period, false)],
];

describe("a renewal of an active subscription, by how late it is paid", () => {
  it.each([
    ["at the end", 0],
    ["an hour after the end", MS_PER_HOUR],
    ["exactly 48 hours after the end", GRACE_MS],
  ])("continues from the old end when paid %s", (_name, lateMs) => {
    expect(
      applyPayment(RENEWING, renewalAt(shifted(PERIOD_END, lateMs), FOUR_WEEKS)),
    ).toStrictEqual(periodOf(PERIOD_END, fourWeeksAfter(PERIOD_END)));
  });

  it("starts at the payment when paid a millisecond later than 48 hours after the end", () => {
    expect(applyPayment(RENEWING, renewalAt(JUST_TOO_LATE, FOUR_WEEKS))).toStrictEqual(
      periodOf(JUST_TOO_LATE, fourWeeksAfter(JUST_TOO_LATE)),
    );
  });

  it("counts the 48 hours in real time across the spring change", () => {
    const end = new Date("2027-03-27T08:00:00.000Z");
    const state = buildState({ currentPeriodEnd: end });
    const lastInTime = shifted(end, GRACE_MS);
    const tooLate = shifted(lastInTime, 1);

    expect(applyPayment(state, renewalAt(tooLate, FOUR_WEEKS)).periodStart).toEqual(tooLate);
    expect(applyPayment(state, renewalAt(lastInTime, FOUR_WEEKS)).periodStart).toEqual(end);
  });
});

type GraceCase = [name: string, declinedLateMs: number, paidLateMs: number, period: Period];

const FROM_THE_OLD_END: GraceCase[] = [
  ["declined exactly 48 hours after the end", GRACE_MS, GRACE_MS + MS_PER_HOUR, FOUR_WEEKS],
  [
    "whose day from the end is over a millisecond after the payment",
    5 * MS_PER_MINUTE,
    24 * MS_PER_HOUR - 1,
    ONE_DAY,
  ],
];

const FROM_THE_PAYMENT: GraceCase[] = [
  [
    "declined a millisecond later than 48 hours after the end",
    GRACE_MS + 1,
    GRACE_MS + MS_PER_HOUR,
    FOUR_WEEKS,
  ],
  ["whose day from the end is over at the payment", 5 * MS_PER_MINUTE, 24 * MS_PER_HOUR, ONE_DAY],
];

describe.each(PAYMENT_FORMS)("%s made in the grace", (_form, autoRenew, payAt) => {
  describe.each([
    ["a past-due subscription", pastDueSince],
    ["a subscription that expired with its grace", expiredByGraceSince],
  ])("over %s", (_state, stateSince) => {
    it.each(FROM_THE_OLD_END)(
      "continues from the old end for one %s",
      (_name, declinedLateMs, paidLateMs, period) => {
        const state = stateSince(shifted(PERIOD_END, declinedLateMs));

        expect(applyPayment(state, payAt(shifted(PERIOD_END, paidLateMs), period))).toStrictEqual(
          periodOf(PERIOD_END, endOf(PERIOD_END, period), { autoRenew }),
        );
      },
    );

    it.each(FROM_THE_PAYMENT)(
      "starts at the payment for one %s",
      (_name, declinedLateMs, paidLateMs, period) => {
        const state = stateSince(shifted(PERIOD_END, declinedLateMs));
        const paidAt = shifted(PERIOD_END, paidLateMs);

        expect(applyPayment(state, payAt(paidAt, period))).toStrictEqual(
          periodOf(paidAt, endOf(paidAt, period), { autoRenew }),
        );
      },
    );
  });

  it.each([
    ["in time", MS_PER_HOUR],
    ["later than 48 hours after the end", GRACE_MS + MS_PER_HOUR],
  ])(
    "continues from the old end when paid before it and told after a decline %s",
    (_name, declinedLateMs) => {
      const state = expiredByGraceSince(shifted(PERIOD_END, declinedLateMs));

      expect(
        applyPayment(state, payAt(shifted(PERIOD_END, -MS_PER_HOUR), FOUR_WEEKS)),
      ).toStrictEqual(periodOf(PERIOD_END, fourWeeksAfter(PERIOD_END), { autoRenew }));
    },
  );
});

describe("a renewal that starts at the payment", () => {
  it("leaves the renewal off on a subscription that has it off", () => {
    const state = { ...pastDueSince(JUST_TOO_LATE), autoRenew: false };
    const paidAt = shifted(JUST_TOO_LATE, MS_PER_HOUR);

    expect(applyPayment(state, renewalAt(paidAt, FOUR_WEEKS))).toStrictEqual(
      periodOf(paidAt, fourWeeksAfter(paidAt), { autoRenew: false }),
    );
  });
});

describe.each([
  ["cancelled in its grace", canceledAt(CANCEL_IN_GRACE)],
  ["that expired by a cancel in its grace", expiredAfterCancelAt(CANCEL_IN_GRACE)],
])("a payment made before the cancel, over a subscription %s", (_name, state) => {
  const canceled = { status: SubscriptionStatus.CANCELED, canceledAt: CANCEL_IN_GRACE };

  it.each<[string, Payment]>([
    ["renewal", renewalAt(PAID_BEFORE_THE_CANCEL, FOUR_WEEKS)],
    ["purchase", purchaseAt(PAID_BEFORE_THE_CANCEL, FOUR_WEEKS, false)],
  ])("adds the period of a %s from the old end and stays cancelled", (_kind, payment) => {
    expect(applyPayment(state, payment)).toStrictEqual(
      periodOf(PERIOD_END, fourWeeksAfter(PERIOD_END), canceled),
    );
  });

  it.each<[string, Payment]>([
    ["renewal", renewalAt(PAID_BEFORE_THE_CANCEL, ONE_DAY)],
    ["purchase", purchaseAt(PAID_BEFORE_THE_CANCEL, ONE_DAY, false)],
  ])(
    "adds a day of a %s from the payment when the one from the old end is over",
    (_kind, payment) => {
      expect(applyPayment(state, payment)).toStrictEqual(
        periodOf(PAID_BEFORE_THE_CANCEL, dayAfter(PAID_BEFORE_THE_CANCEL), canceled),
      );
    },
  );
});

describe("a purchase over an active subscription that renews itself", () => {
  it.each<[string, Date, Period, boolean]>([
    ["later than 48 hours, auto-renewing", JUST_TOO_LATE, FOUR_WEEKS, true],
    ["later than 48 hours, for one period", JUST_TOO_LATE, FOUR_WEEKS, false],
    ["after a whole day, auto-renewing", shifted(PERIOD_END, 30 * MS_PER_HOUR), ONE_DAY, true],
    ["after a whole day, for one period", shifted(PERIOD_END, 30 * MS_PER_HOUR), ONE_DAY, false],
  ])("extends it from its end when paid %s", (_name, paidAt, period, autoRenew) => {
    const periodEnd = endOf(PERIOD_END, period);

    expect(applyPayment(RENEWING, purchaseAt(paidAt, period, autoRenew))).toStrictEqual({
      next: buildState({ currentPeriodStart: PERIOD_START, currentPeriodEnd: periodEnd }),
      periodStart: PERIOD_END,
      periodEnd,
    });
  });
});

type ClockCase = [name: string, end: string, paidAt: string, start: string, nextEnd: string];

const ACROSS_THE_CLOCKS: ClockCase[] = [
  [
    "at the end of the 23 hours of the spring day",
    "2027-03-27T08:00:00.000Z",
    "2027-03-28T07:00:00.000Z",
    "2027-03-28T07:00:00.000Z",
    "2027-03-29T07:00:00.000Z",
  ],
  [
    "a millisecond before the end of the spring day",
    "2027-03-27T08:00:00.000Z",
    "2027-03-28T06:59:59.999Z",
    "2027-03-27T08:00:00.000Z",
    "2027-03-28T07:00:00.000Z",
  ],
  [
    "two hours after the end of the spring day",
    "2027-03-27T08:00:00.000Z",
    "2027-03-28T09:00:00.000Z",
    "2027-03-28T09:00:00.000Z",
    "2027-03-29T09:00:00.000Z",
  ],
  [
    "at the end of the 25 hours of the autumn day",
    "2027-10-30T07:00:00.000Z",
    "2027-10-31T08:00:00.000Z",
    "2027-10-31T08:00:00.000Z",
    "2027-11-01T08:00:00.000Z",
  ],
  [
    "in the last hour of the autumn day",
    "2027-10-30T07:00:00.000Z",
    "2027-10-31T07:30:00.000Z",
    "2027-10-30T07:00:00.000Z",
    "2027-10-31T08:00:00.000Z",
  ],
];

describe.each(PAYMENT_FORMS)("%s of a day in the grace", (_form, autoRenew, payAt) => {
  it.each(ACROSS_THE_CLOCKS)("paid %s", (_name, end, paidAt, start, nextEnd) => {
    const state = pastDueSince(shifted(new Date(end), 5 * MS_PER_MINUTE), new Date(end));

    expect(applyPayment(state, payAt(new Date(paidAt), ONE_DAY))).toStrictEqual(
      periodOf(new Date(start), new Date(nextEnd), { autoRenew }),
    );
  });
});

describe("a renewal paid at the end of its period, by the clocks of Kyiv", () => {
  it.each([
    ["4 weeks into summer time", "2027-03-01T08:00", "2027-03-29T07:00", FOUR_WEEKS],
    ["4 weeks into winter time", "2027-10-04T07:00", "2027-11-01T08:00", FOUR_WEEKS],
    ["1 day across the spring change", "2027-03-27T08:00", "2027-03-28T07:00", ONE_DAY],
    ["1 day across the autumn change", "2027-10-30T07:00", "2027-10-31T08:00", ONE_DAY],
    ["1 day after the change", "2027-03-28T07:00", "2027-03-29T07:00", ONE_DAY],
  ])("covers %s", (_name, end, nextEnd, period) => {
    const start = new Date(`${end}:00.000Z`);

    expect(
      applyPayment(buildState({ currentPeriodEnd: start }), renewalAt(start, period)),
    ).toStrictEqual(periodOf(start, new Date(`${nextEnd}:00.000Z`)));
  });
});
