import { describe, expect, it } from "vitest";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";
import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";

import { resolveEnrollmentAccess } from "../../authz/enrollment-access";

import { settleSubscription } from "./subscription-now";
import { type SubscriptionState } from "./subscription-state-machine.types";

const PERIOD_START = new Date("2026-09-01T09:30:00.000Z");
const PERIOD_END = new Date("2026-09-29T09:30:00.000Z");
const GRACE_ENDS_AT = new Date("2026-10-01T11:00:00.000Z");
const MID_PERIOD = new Date("2026-09-15T12:00:00.000Z");
const IN_GRACE = new Date("2026-09-30T08:00:00.000Z");
const LONG_AFTER = new Date("2027-03-01T00:00:00.000Z");

const justBefore = (instant: Date): Date => new Date(instant.getTime() - 1);
const justAfter = (instant: Date): Date => new Date(instant.getTime() + 1);

const buildState = (overrides: Partial<SubscriptionState> = {}): SubscriptionState => ({
  status: SubscriptionStatus.ACTIVE,
  autoRenew: true,
  currentPeriodStart: PERIOD_START,
  currentPeriodEnd: PERIOD_END,
  graceEndsAt: null,
  canceledAt: null,
  endedAt: null,
  ...overrides,
});

const RENEWING = buildState();
const ONE_OFF = buildState({ autoRenew: false });
const PAST_DUE = buildState({ status: SubscriptionStatus.PAST_DUE, graceEndsAt: GRACE_ENDS_AT });
const PAST_DUE_WITHOUT_GRACE = buildState({ status: SubscriptionStatus.PAST_DUE });
const CANCELED = buildState({ status: SubscriptionStatus.CANCELED, canceledAt: MID_PERIOD });
const CANCELED_IN_GRACE = buildState({
  status: SubscriptionStatus.CANCELED,
  canceledAt: IN_GRACE,
});
const EXPIRED = buildState({ status: SubscriptionStatus.EXPIRED, endedAt: PERIOD_END });

const STATES: [name: string, state: SubscriptionState][] = [
  ["an auto-renewing subscription", RENEWING],
  ["a one-off subscription", ONE_OFF],
  ["a past-due subscription", PAST_DUE],
  ["a past-due subscription without a grace", PAST_DUE_WITHOUT_GRACE],
  ["a cancelled subscription", CANCELED],
  ["a subscription cancelled in the grace", CANCELED_IN_GRACE],
  ["an expired subscription", EXPIRED],
];

const INSTANTS = [
  MID_PERIOD,
  justBefore(PERIOD_END),
  PERIOD_END,
  justAfter(PERIOD_END),
  justBefore(GRACE_ENDS_AT),
  GRACE_ENDS_AT,
  justAfter(GRACE_ENDS_AT),
  LONG_AFTER,
];

type DueCase = [name: string, state: SubscriptionState, now: Date, endedAt: Date];

const DUE: DueCase[] = [
  ["a one-off subscription at its period end", ONE_OFF, PERIOD_END, PERIOD_END],
  ["a one-off subscription long after its end", ONE_OFF, LONG_AFTER, PERIOD_END],
  ["a cancelled subscription at its period end", CANCELED, PERIOD_END, PERIOD_END],
  ["a subscription cancelled in the grace", CANCELED_IN_GRACE, IN_GRACE, IN_GRACE],
  ["a past-due subscription at the end of its grace", PAST_DUE, GRACE_ENDS_AT, GRACE_ENDS_AT],
  ["a past-due subscription without a grace", PAST_DUE_WITHOUT_GRACE, IN_GRACE, IN_GRACE],
];

const NOT_DUE: [name: string, state: SubscriptionState, now: Date][] = [
  ["an auto-renewing subscription long after its end", RENEWING, LONG_AFTER],
  ["a one-off subscription before its end", ONE_OFF, justBefore(PERIOD_END)],
  ["a cancelled subscription before its end", CANCELED, justBefore(PERIOD_END)],
  ["a past-due subscription in its grace", PAST_DUE, justBefore(GRACE_ENDS_AT)],
  ["an expired subscription", EXPIRED, LONG_AFTER],
];

describe("settleSubscription", () => {
  it.each(STATES)("expires %s exactly when the access gate closes it", (_name, state) => {
    const expiredAt = INSTANTS.filter(
      (now) => settleSubscription(state, now).status === SubscriptionStatus.EXPIRED,
    );
    const closedAt = INSTANTS.filter(
      (now) => resolveEnrollmentAccess({ subscription: state }, now) === EnrollmentAccess.CLOSED,
    );

    expect(expiredAt).toEqual(closedAt);
  });

  it.each(DUE)("applies the due end to %s", (_name, state, now, endedAt) => {
    expect(settleSubscription(state, now)).toStrictEqual({
      ...state,
      status: SubscriptionStatus.EXPIRED,
      graceEndsAt: null,
      endedAt,
    });
  });

  it.each(NOT_DUE)("leaves %s as it is", (_name, state, now) => {
    expect(settleSubscription(state, now)).toStrictEqual(state);
  });
});
