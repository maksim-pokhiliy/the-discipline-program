import { describe, expect, it } from "vitest";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";
import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";

import { type EnrollmentAccessInput, resolveEnrollmentAccess } from "./enrollment-access";

type GatedSubscription = NonNullable<EnrollmentAccessInput["subscription"]>;

const NOW = new Date("2026-09-15T12:00:00.000Z");
const AHEAD = new Date("2026-09-29T09:30:00.000Z");
const INVALID_DATE = new Date(NaN);

const oneOffEndingAt = (currentPeriodEnd: Date): GatedSubscription => ({
  status: SubscriptionStatus.ACTIVE,
  autoRenew: false,
  currentPeriodEnd,
  graceEndsAt: null,
});

const canceledEndingAt = (currentPeriodEnd: Date): GatedSubscription => ({
  status: SubscriptionStatus.CANCELED,
  autoRenew: true,
  currentPeriodEnd,
  graceEndsAt: null,
});

const pastDueWithGraceUntil = (graceEndsAt: Date): GatedSubscription => ({
  status: SubscriptionStatus.PAST_DUE,
  autoRenew: true,
  currentPeriodEnd: AHEAD,
  graceEndsAt,
});

describe("resolveEnrollmentAccess with an invalid date", () => {
  it.each([
    ["a one-off subscription", "period end", oneOffEndingAt],
    ["a cancelled subscription", "period end", canceledEndingAt],
    ["a past-due subscription", "grace end", pastDueWithGraceUntil],
  ])(
    "closes %s whose %s is invalid and opens it when it is ahead",
    (_name, _boundary, endingAt) => {
      expect(resolveEnrollmentAccess({ subscription: endingAt(AHEAD) }, NOW)).toBe(
        EnrollmentAccess.OPEN,
      );
      expect(resolveEnrollmentAccess({ subscription: endingAt(INVALID_DATE) }, NOW)).toBe(
        EnrollmentAccess.CLOSED,
      );
    },
  );
});
