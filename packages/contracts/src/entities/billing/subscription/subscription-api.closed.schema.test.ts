import { describe, expect, it } from "vitest";

import { athleteSubscriptionSchema } from "./subscription-api.schema";

const ANSWER = athleteSubscriptionSchema.pick({ closedReason: true, enrolledPlanIds: true });

const FIRST_PLAN = "clz00000000000000000pln1";
const SECOND_PLAN = "clz00000000000000000pln2";

const isAccepted = (answer: Record<string, unknown>): boolean => ANSWER.safeParse(answer).success;

describe("the closed program in athleteSubscriptionSchema", () => {
  it.each(["PAYMENT_FAILED", "CANCELED", "PERIOD_ENDED", null])(
    "may tell %s as the reason",
    (closedReason) => {
      const answer = { closedReason, enrolledPlanIds: [] };

      expect(ANSWER.parse(answer)).toEqual(answer);
    },
  );

  it.each([
    ["a reason that is none of the three", { closedReason: "REFUNDED", enrolledPlanIds: [] }],
    ["a status in place of a reason", { closedReason: "EXPIRED", enrolledPlanIds: [] }],
    ["no word on the reason", { enrolledPlanIds: [] }],
    ["no word on the plans", { closedReason: null }],
    ["null in place of the plans", { closedReason: null, enrolledPlanIds: null }],
    [
      "a plan id that is not a cuid",
      { closedReason: null, enrolledPlanIds: [FIRST_PLAN, "not-a-cuid"] },
    ],
  ])("is refused with %s", (_name, answer) => {
    expect(isAccepted({ closedReason: null, enrolledPlanIds: [FIRST_PLAN] })).toBe(true);
    expect(isAccepted(answer)).toBe(false);
  });

  it("may name several plans", () => {
    const answer = { closedReason: null, enrolledPlanIds: [FIRST_PLAN, SECOND_PLAN] };

    expect(ANSWER.parse(answer)).toEqual(answer);
  });

  it("adds two keys to the sixteen there were", () => {
    expect(Object.keys(athleteSubscriptionSchema.shape).sort()).toEqual(
      [
        "id",
        "productId",
        "productTitle",
        "status",
        "autoRenew",
        "currentPeriodStart",
        "currentPeriodEnd",
        "graceEndsAt",
        "canceledAt",
        "endedAt",
        "currentPrice",
        "isAccessOpen",
        "canCancel",
        "canPay",
        "canRetryCharge",
        "retriesLeft",
        "closedReason",
        "enrolledPlanIds",
      ].sort(),
    );
  });
});
