import { describe, expect, it } from "vitest";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";
import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";

import { applySubscriptionEvent } from "../endpoints/billing/subscription-state-machine";
import { type SubscriptionState } from "../endpoints/billing/subscription-state-machine.types";

import { type EnrollmentAccessInput, resolveEnrollmentAccess } from "./enrollment-access";

type GatedSubscription = NonNullable<EnrollmentAccessInput["subscription"]>;

const PERIOD_START = new Date("2026-09-01T09:30:00.000Z");
const PERIOD_END = new Date("2026-09-29T09:30:00.000Z");
const GRACE_ENDS_AT = new Date("2026-10-01T11:00:00.000Z");
const LONG_BEFORE = new Date("2026-09-02T00:00:00.000Z");
const LONG_AFTER = new Date("2027-03-01T00:00:00.000Z");

const justBefore = (instant: Date): Date => new Date(instant.getTime() - 1);
const justAfter = (instant: Date): Date => new Date(instant.getTime() + 1);

const accessOf = (overrides: Partial<GatedSubscription>, now: Date): EnrollmentAccess =>
  resolveEnrollmentAccess(
    {
      subscription: {
        status: SubscriptionStatus.ACTIVE,
        autoRenew: false,
        currentPeriodEnd: PERIOD_END,
        graceEndsAt: null,
        ...overrides,
      },
    },
    now,
  );

const PAST_DUE: Partial<GatedSubscription> = {
  status: SubscriptionStatus.PAST_DUE,
  autoRenew: true,
  graceEndsAt: GRACE_ENDS_AT,
};

const buildState = (overrides: Partial<SubscriptionState>): SubscriptionState => ({
  status: SubscriptionStatus.ACTIVE,
  autoRenew: true,
  currentPeriodStart: PERIOD_START,
  currentPeriodEnd: PERIOD_END,
  graceEndsAt: null,
  canceledAt: null,
  endedAt: null,
  ...overrides,
});

const LIVE_STATES: [name: string, state: SubscriptionState][] = [
  ["an auto-renewing subscription", buildState({})],
  ["a one-off subscription", buildState({ autoRenew: false })],
  [
    "a past-due subscription",
    buildState({ status: SubscriptionStatus.PAST_DUE, graceEndsAt: GRACE_ENDS_AT }),
  ],
  ["a past-due subscription without a grace", buildState({ status: SubscriptionStatus.PAST_DUE })],
  [
    "a cancelled subscription",
    buildState({ status: SubscriptionStatus.CANCELED, canceledAt: LONG_BEFORE }),
  ],
  [
    "a subscription cancelled in the grace",
    buildState({ status: SubscriptionStatus.CANCELED, canceledAt: justBefore(GRACE_ENDS_AT) }),
  ],
];

const INSTANTS = [
  LONG_BEFORE,
  justBefore(PERIOD_END),
  PERIOD_END,
  justAfter(PERIOD_END),
  justBefore(GRACE_ENDS_AT),
  GRACE_ENDS_AT,
  justAfter(GRACE_ENDS_AT),
  LONG_AFTER,
];

describe("resolveEnrollmentAccess", () => {
  it("opens an enrollment without a subscription at any time", () => {
    const answers = [LONG_BEFORE, PERIOD_END, LONG_AFTER].map((now) =>
      resolveEnrollmentAccess({ subscription: null }, now),
    );

    expect(answers).toEqual([EnrollmentAccess.OPEN, EnrollmentAccess.OPEN, EnrollmentAccess.OPEN]);
  });

  it.each([
    ["before the period end", justBefore(PERIOD_END)],
    ["at the period end", PERIOD_END],
    ["long after the period end", LONG_AFTER],
  ])("opens an auto-renewing subscription %s", (_when, now) => {
    expect(accessOf({ autoRenew: true }, now)).toBe(EnrollmentAccess.OPEN);
  });

  it("opens a one-off subscription a millisecond before the period end", () => {
    expect(accessOf({ autoRenew: false }, justBefore(PERIOD_END))).toBe(EnrollmentAccess.OPEN);
  });

  it.each([
    ["at the period end", PERIOD_END],
    ["after the period end", LONG_AFTER],
  ])("closes a one-off subscription %s", (_when, now) => {
    expect(accessOf({ autoRenew: false }, now)).toBe(EnrollmentAccess.CLOSED);
  });

  it("opens a past-due subscription a millisecond before the grace ends", () => {
    expect(accessOf(PAST_DUE, justBefore(GRACE_ENDS_AT))).toBe(EnrollmentAccess.OPEN);
  });

  it.each([
    ["at the end of the grace", GRACE_ENDS_AT],
    ["after the grace", LONG_AFTER],
  ])("closes a past-due subscription %s", (_when, now) => {
    expect(accessOf(PAST_DUE, now)).toBe(EnrollmentAccess.CLOSED);
  });

  it("closes a past-due subscription without a grace even before the period end", () => {
    expect(accessOf({ ...PAST_DUE, graceEndsAt: null }, LONG_BEFORE)).toBe(EnrollmentAccess.CLOSED);
  });

  it.each([true, false])(
    "opens a cancelled subscription a millisecond before the period end with autoRenew %s",
    (autoRenew) => {
      expect(
        accessOf({ status: SubscriptionStatus.CANCELED, autoRenew }, justBefore(PERIOD_END)),
      ).toBe(EnrollmentAccess.OPEN);
    },
  );

  it.each([
    ["at the period end with autoRenew true", true, PERIOD_END],
    ["at the period end with autoRenew false", false, PERIOD_END],
    ["after the period end with autoRenew true", true, LONG_AFTER],
    ["after the period end with autoRenew false", false, LONG_AFTER],
  ])("closes a cancelled subscription %s", (_when, autoRenew, now) => {
    expect(accessOf({ status: SubscriptionStatus.CANCELED, autoRenew }, now)).toBe(
      EnrollmentAccess.CLOSED,
    );
  });

  it("does not reopen a cancelled subscription by a leftover grace", () => {
    expect(
      accessOf(
        { status: SubscriptionStatus.CANCELED, autoRenew: true, graceEndsAt: LONG_AFTER },
        PERIOD_END,
      ),
    ).toBe(EnrollmentAccess.CLOSED);
  });

  it.each([true, false])(
    "closes an expired subscription even before the period end with autoRenew %s",
    (autoRenew) => {
      expect(accessOf({ status: SubscriptionStatus.EXPIRED, autoRenew }, LONG_BEFORE)).toBe(
        EnrollmentAccess.CLOSED,
      );
    },
  );

  it("closes a subscription whose status it does not know", () => {
    const unknownStatus: string = "TRIALING";

    expect(
      accessOf(
        {
          status: unknownStatus as GatedSubscription["status"],
          autoRenew: true,
          graceEndsAt: LONG_AFTER,
        },
        LONG_BEFORE,
      ),
    ).toBe(EnrollmentAccess.CLOSED);
  });
});

describe("resolveEnrollmentAccess and applySubscriptionEvent", () => {
  it.each(LIVE_STATES)("close and end %s at the same instants", (_name, state) => {
    const closedAt = INSTANTS.filter(
      (now) => resolveEnrollmentAccess({ subscription: state }, now) === EnrollmentAccess.CLOSED,
    );
    const endedAt = INSTANTS.filter((now) =>
      [
        applySubscriptionEvent(state, { kind: "period-ended", now }),
        applySubscriptionEvent(state, { kind: "grace-ended", now }),
      ].some((transition) => transition.kind === "applied"),
    );

    expect(closedAt).toEqual(endedAt);
  });
});
