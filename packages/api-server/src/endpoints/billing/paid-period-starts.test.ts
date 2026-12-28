import { describe, expect, it } from "vitest";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";
import { PeriodUnit } from "@repo/contracts/common";

import {
  buildState,
  CANCELED,
  CANCELED_AT,
  canceledAt,
  EXPIRED,
  expiredAfterCancelAt,
  fourWeeksAfter,
  GRACE_ENDS_AT,
  IN_GRACE,
  IN_PERIOD,
  ONE_OFF,
  PAST_DUE,
  PAST_DUE_WITHOUT_GRACE,
  PERIOD_END,
  PERIOD_START,
  RENEWING,
  shifted,
} from "./__fixtures__/subscription-states";
import { accessEndOf, applyPayment } from "./paid-period";
import { type SubscriptionState } from "./subscription-state-machine.types";

const EXPIRED_WITH_ITS_GRACE = buildState({
  status: SubscriptionStatus.EXPIRED,
  endedAt: GRACE_ENDS_AT,
});

const buy = (state: SubscriptionState, paidAt: Date) =>
  applyPayment(state, {
    kind: "purchase",
    paidAt,
    period: { periodCount: 4, periodUnit: PeriodUnit.WEEK },
    autoRenew: false,
  });

type StartCase = [
  name: string,
  state: SubscriptionState,
  paidAt: Date,
  periodStart: Date,
  rowStart: Date,
];

const JUST_AFTER_END = shifted(PERIOD_END, 1);

const STARTS: StartCase[] = [
  [
    "a one-off subscription, a millisecond before its end",
    ONE_OFF,
    shifted(PERIOD_END, -1),
    PERIOD_END,
    PERIOD_START,
  ],
  ["a one-off subscription, at its end", ONE_OFF, PERIOD_END, PERIOD_END, PERIOD_END],
  [
    "a one-off subscription, a millisecond after its end",
    ONE_OFF,
    JUST_AFTER_END,
    JUST_AFTER_END,
    JUST_AFTER_END,
  ],
  [
    "a past-due subscription, a millisecond before its grace ends",
    PAST_DUE,
    shifted(GRACE_ENDS_AT, -1),
    PERIOD_END,
    PERIOD_END,
  ],
  [
    "a past-due subscription, at the end of its grace",
    PAST_DUE,
    GRACE_ENDS_AT,
    GRACE_ENDS_AT,
    GRACE_ENDS_AT,
  ],
  [
    "a cancelled subscription, a millisecond before its end",
    CANCELED,
    shifted(PERIOD_END, -1),
    PERIOD_END,
    PERIOD_START,
  ],
  [
    "an expired subscription, paid before its end and told late",
    EXPIRED,
    IN_PERIOD,
    PERIOD_END,
    PERIOD_END,
  ],
  [
    "a subscription that expired with its grace, paid in that grace and told late",
    EXPIRED_WITH_ITS_GRACE,
    IN_GRACE,
    PERIOD_END,
    PERIOD_END,
  ],
  [
    "a subscription that expired with its grace, paid at the end of it",
    EXPIRED_WITH_ITS_GRACE,
    GRACE_ENDS_AT,
    GRACE_ENDS_AT,
    GRACE_ENDS_AT,
  ],
];

describe("the start of a bought period, by the instant of the payment", () => {
  it.each(STARTS)("%s", (_name, state, paidAt, periodStart, rowStart) => {
    const { next, ...bought } = buy(state, paidAt);

    expect(bought).toStrictEqual({ periodStart, periodEnd: fourWeeksAfter(periodStart) });
    expect(next).toStrictEqual(
      buildState({
        autoRenew: false,
        currentPeriodStart: rowStart,
        currentPeriodEnd: fourWeeksAfter(periodStart),
      }),
    );
  });
});

describe("a purchase and a cancel around the same instant", () => {
  it.each([
    ["at the payment", IN_PERIOD, SubscriptionStatus.CANCELED],
    ["a millisecond after it", shifted(IN_PERIOD, 1), SubscriptionStatus.CANCELED],
    ["a millisecond before it", shifted(IN_PERIOD, -1), SubscriptionStatus.ACTIVE],
  ])("adds the period to a row cancelled %s", (_name, cancel, status) => {
    const { next } = buy(canceledAt(cancel), IN_PERIOD);

    expect({ status: next.status, currentPeriodEnd: next.currentPeriodEnd }).toEqual({
      status,
      currentPeriodEnd: fourWeeksAfter(PERIOD_END),
    });
  });
});

describe("accessEndOf", () => {
  it.each<[string, SubscriptionState, Date | null]>([
    ["a subscription that renews itself never ends", RENEWING, null],
    ["a one-off subscription ends with its period", ONE_OFF, PERIOD_END],
    ["a past-due subscription ends with its grace", PAST_DUE, GRACE_ENDS_AT],
    ["a past-due one without a grace ends with its period", PAST_DUE_WITHOUT_GRACE, PERIOD_END],
    ["one cancelled in its period ends with the period", canceledAt(CANCELED_AT), PERIOD_END],
    ["one cancelled in its grace ends with the cancel", canceledAt(IN_GRACE), IN_GRACE],
    ["one cancelled without a date ends with its period", canceledAt(null), PERIOD_END],
    ["an expired one ended when it says", expiredAfterCancelAt(IN_GRACE), IN_GRACE],
    [
      "an expired one that does not say ended with its period",
      { ...EXPIRED, endedAt: null },
      PERIOD_END,
    ],
  ])("%s", (_name, state, end) => {
    expect(accessEndOf(state)).toEqual(end);
  });
});
