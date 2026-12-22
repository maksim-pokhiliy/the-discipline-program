import { describe, expect, it } from "vitest";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";

import { applySubscriptionEvent } from "./subscription-state-machine";
import { type SubscriptionState } from "./subscription-state-machine.types";

const PERIOD_START = new Date("2026-09-01T09:30:00.000Z");
const PERIOD_END = new Date("2026-09-29T09:30:00.000Z");
const AFTER_PERIOD = new Date("2026-10-04T08:00:00.000Z");

const CANCELED_WITHOUT_DATE: SubscriptionState = {
  status: SubscriptionStatus.CANCELED,
  autoRenew: true,
  currentPeriodStart: PERIOD_START,
  currentPeriodEnd: PERIOD_END,
  graceEndsAt: null,
  canceledAt: null,
  endedAt: null,
};

describe("applySubscriptionEvent on a cancelled subscription without a cancel date", () => {
  it.each([
    ["at the period end", PERIOD_END],
    ["after the period end", AFTER_PERIOD],
  ])("expires it as of the period end when the period-ended event comes %s", (_when, now) => {
    expect(
      applySubscriptionEvent(CANCELED_WITHOUT_DATE, { kind: "period-ended", now }),
    ).toStrictEqual({
      kind: "applied",
      next: {
        status: SubscriptionStatus.EXPIRED,
        autoRenew: true,
        currentPeriodStart: PERIOD_START,
        currentPeriodEnd: PERIOD_END,
        graceEndsAt: null,
        canceledAt: null,
        endedAt: PERIOD_END,
      },
    });
  });
});
