import { describe, expect, it } from "vitest";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";

import { isSubscriptionBacked } from "./enrollment-access";

const AHEAD = new Date("2099-01-01T00:00:00.000Z");
const BEHIND = new Date("2020-01-01T00:00:00.000Z");

const FORMS = Object.values(SubscriptionStatus).flatMap((status) =>
  [AHEAD, BEHIND].map((end) => [status, end.toISOString(), end] as const),
);

describe("isSubscriptionBacked", () => {
  it("answers no for an enrollment without a subscription", () => {
    expect(isSubscriptionBacked({ subscription: null })).toBe(false);
  });

  it.each(FORMS)(
    "answers yes for a subscription in %s that ends at %s",
    (status, _instant, end) => {
      expect(
        isSubscriptionBacked({
          subscription: { status, autoRenew: false, currentPeriodEnd: end, graceEndsAt: end },
        }),
      ).toBe(true);
    },
  );
});
