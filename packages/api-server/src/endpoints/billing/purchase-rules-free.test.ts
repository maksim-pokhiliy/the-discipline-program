import { describe, expect, it } from "vitest";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";

import { saleDecisionOf } from "./purchase-rules";
import { type SubscriptionState } from "./subscription-state-machine.types";

const NOW = new Date("2026-09-15T12:00:00.000Z");
const PERIOD_START = new Date("2026-09-01T09:30:00.000Z");
const PERIOD_END = new Date("2026-09-29T09:30:00.000Z");
const OVER_SINCE = new Date("2026-08-30T09:30:00.000Z");
const PRODUCT_ID = "clz00000000000000000prd1";
const PLAN_ID = "clz00000000000000000pln1";

const OPEN: SubscriptionState = {
  status: SubscriptionStatus.ACTIVE,
  autoRenew: false,
  currentPeriodStart: PERIOD_START,
  currentPeriodEnd: PERIOD_END,
  graceEndsAt: null,
  canceledAt: null,
  endedAt: null,
};

const OWN_STATES: [name: string, state: SubscriptionState][] = [
  ["a one-off row", OPEN],
  ["a cancelled row", { ...OPEN, status: SubscriptionStatus.CANCELED, canceledAt: PERIOD_START }],
  [
    "a past-due row",
    {
      ...OPEN,
      status: SubscriptionStatus.PAST_DUE,
      autoRenew: true,
      currentPeriodEnd: OVER_SINCE,
      graceEndsAt: PERIOD_END,
    },
  ],
  [
    "an expired row",
    {
      ...OPEN,
      status: SubscriptionStatus.EXPIRED,
      currentPeriodEnd: OVER_SINCE,
      endedAt: OVER_SINCE,
    },
  ],
];

const decide = (amountCents: number, ownState: SubscriptionState | null) =>
  saleDecisionOf(
    {
      price: {
        amountCents,
        currency: "UAH",
        autoRenew: false,
        isActive: true,
        product: {
          isActive: true,
          deletedAt: null,
          plans: [
            {
              planId: PLAN_ID,
              delivery: "JOIN",
              plan: { name: "Strength", status: "ACTIVE", deletedAt: null },
            },
          ],
        },
      },
      productId: PRODUCT_ID,
      autoRenew: false,
      ownState,
      subscriptions: [],
    },
    NOW,
  );

describe("the sale of a price of 0", () => {
  it.each(OWN_STATES)("is refused to an athlete with %s of the product", (_name, state) => {
    expect(decide(0, state)).toEqual({ kind: "not-for-sale", reason: "FREE_ALREADY_USED" });
  });

  it("is first of all something he has when his row renews itself", () => {
    expect(decide(0, { ...OPEN, autoRenew: true })).toEqual({ kind: "already-subscribed" });
  });

  it("is open to an athlete without a row", () => {
    expect(decide(0, null)).toEqual({ kind: "for-sale", purchaseKind: "NEW", alreadyPaid: [] });
  });
});

describe("the sale of any other price", () => {
  it.each(OWN_STATES)("is open to an athlete with %s of the product", (_name, state) => {
    expect(decide(1, state)).toMatchObject({ kind: "for-sale" });
  });
});
