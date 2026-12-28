import { describe, expect, it } from "vitest";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";
import { InternalServerError } from "@repo/errors";

import {
  CANCELED,
  EXPIRED,
  expiredAfterCancelAt,
  IN_PERIOD,
  NEXT_END,
  ONE_OFF,
  PAST_DUE,
  PERIOD_END,
  RENEWING,
  CANCELED_AT,
  shifted,
} from "./__fixtures__/subscription-states";
import { applySubscriptionEvent } from "./subscription-state-machine";
import { type SubscriptionEvent, type SubscriptionState } from "./subscription-state-machine.types";

const REFUNDED_AT = IN_PERIOD;
const INVALID_DATE = new Date(Number.NaN);

const refund = (periodEnd: Date, refundedAt: Date = REFUNDED_AT): SubscriptionEvent => ({
  kind: "payment-refunded",
  refundedAt,
  periodEnd,
});

const OPEN_ROWS: [name: string, state: SubscriptionState][] = [
  ["an auto-renewing subscription", RENEWING],
  ["a one-off subscription", ONE_OFF],
  ["a cancelled subscription", CANCELED],
];

const EXPIRED_ROWS: [name: string, state: SubscriptionState][] = [
  ["an expired subscription", EXPIRED],
  ["a subscription that expired after a cancel", expiredAfterCancelAt(CANCELED_AT)],
];

describe("a refund that leaves days", () => {
  it.each(OPEN_ROWS)("keeps %s open to a millisecond after now", (_name, state) => {
    const periodEnd = shifted(REFUNDED_AT, 1);

    expect(applySubscriptionEvent(state, refund(periodEnd))).toStrictEqual({
      kind: "applied",
      next: { ...state, autoRenew: false, currentPeriodEnd: periodEnd },
    });
  });
});

describe("a refund that leaves days to a past-due subscription", () => {
  it.each([
    ["a millisecond after now", shifted(REFUNDED_AT, 1)],
    ["its unchanged end", PERIOD_END],
  ])("makes it active to %s, without a grace and without a renewal", (_name, periodEnd) => {
    expect(applySubscriptionEvent(PAST_DUE, refund(periodEnd))).toStrictEqual({
      kind: "applied",
      next: {
        status: SubscriptionStatus.ACTIVE,
        autoRenew: false,
        currentPeriodStart: PAST_DUE.currentPeriodStart,
        currentPeriodEnd: periodEnd,
        graceEndsAt: null,
        canceledAt: null,
        endedAt: null,
      },
    });
  });
});

describe("a refund that leaves no days", () => {
  it.each([...OPEN_ROWS, ["a past-due subscription", PAST_DUE] as const])(
    "expires %s when its end is now",
    (_name, state) => {
      expect(applySubscriptionEvent(state, refund(REFUNDED_AT))).toStrictEqual({
        kind: "applied",
        next: {
          status: SubscriptionStatus.EXPIRED,
          autoRenew: false,
          currentPeriodStart: state.currentPeriodStart,
          currentPeriodEnd: REFUNDED_AT,
          graceEndsAt: null,
          canceledAt: state.canceledAt,
          endedAt: REFUNDED_AT,
        },
      });
    },
  );

  it("dates the end of the access by the refund when the period ended before it", () => {
    const periodEnd = shifted(REFUNDED_AT, -1);

    expect(applySubscriptionEvent(ONE_OFF, refund(periodEnd))).toStrictEqual({
      kind: "applied",
      next: {
        ...ONE_OFF,
        status: SubscriptionStatus.EXPIRED,
        currentPeriodEnd: periodEnd,
        endedAt: REFUNDED_AT,
      },
    });
  });
});

describe("a refund over a subscription that is over", () => {
  it.each(
    EXPIRED_ROWS.flatMap(([name, state]): [string, string, SubscriptionState, Date][] => [
      [name, "earlier", state, IN_PERIOD],
      [name, "later", state, NEXT_END],
    ]),
  )("turns only the renewal of %s off when the new end is %s", (_name, _when, state, periodEnd) => {
    expect(applySubscriptionEvent(state, refund(periodEnd, shifted(PERIOD_END, 1)))).toStrictEqual({
      kind: "applied",
      next: { ...state, autoRenew: false },
    });
  });
});

describe("a refund that cannot be applied", () => {
  it("has no transition without a row", () => {
    expect(applySubscriptionEvent(null, refund(PERIOD_END))).toStrictEqual({
      kind: "refused",
      reason: "NO_TRANSITION",
    });
  });

  it.each([
    ["a date", refund(PERIOD_END, INVALID_DATE)],
    ["an end", refund(INVALID_DATE)],
  ])("throws without %s", (_name, event) => {
    expect(() => applySubscriptionEvent(RENEWING, event)).toThrow(InternalServerError);
  });
});

describe("a refund and the state it is given", () => {
  it.each([...OPEN_ROWS, ...EXPIRED_ROWS])("leaves %s as it was", (_name, given) => {
    const state = structuredClone(given);

    expect(applySubscriptionEvent(state, refund(REFUNDED_AT))).toMatchObject({ kind: "applied" });
    expect(state).toStrictEqual(given);
  });
});
