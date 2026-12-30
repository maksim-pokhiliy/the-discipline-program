import { describe, expect, it } from "vitest";

import { SubscriptionClosedReason } from "@repo/contracts/billing/subscription";

import { closedReasonOf } from "./subscription-closed-reason";

type ReasonCase = [
  name: string,
  state: Parameters<typeof closedReasonOf>[0],
  reason: SubscriptionClosedReason,
];

const CANCELED_AT = new Date("2027-03-09T08:00:00.000Z");

const REASON_CASES: ReasonCase[] = [
  [
    "his cancel of a renewing one",
    { autoRenew: true, canceledAt: CANCELED_AT },
    SubscriptionClosedReason.CANCELED,
  ],
  [
    "his cancel of one that does not renew",
    { autoRenew: false, canceledAt: CANCELED_AT },
    SubscriptionClosedReason.CANCELED,
  ],
  [
    "the failed payment of a renewing one that he did not cancel",
    { autoRenew: true, canceledAt: null },
    SubscriptionClosedReason.PAYMENT_FAILED,
  ],
  [
    "the end of the period of one that does not renew and that he did not cancel",
    { autoRenew: false, canceledAt: null },
    SubscriptionClosedReason.PERIOD_ENDED,
  ],
];

describe("why a subscription is closed", () => {
  it.each(REASON_CASES)("is %s", (_name, state, reason) => {
    expect(closedReasonOf(state)).toBe(reason);
  });
});
