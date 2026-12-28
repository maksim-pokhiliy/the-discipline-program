import { describe, expect, it } from "vitest";

import { type CoverCandidate, saleDecisionOf } from "./purchase-rules";

const NOW = new Date("2027-03-01T08:00:00.000Z");
const PERIOD_END = new Date("2027-03-10T08:00:00.000Z");

const STRENGTH = "clz00000000000000000pln1";
const RUNNING = "clz00000000000000000pln2";

const cover = (id: string, planIds: string[]): CoverCandidate => ({
  id,
  productId: `product-of-${id}`,
  provider: "MONOBANK",
  status: "ACTIVE",
  autoRenew: true,
  currentPeriodEnd: PERIOD_END,
  graceEndsAt: null,
  product: { title: "Everything", plans: planIds.map((planId) => ({ planId })) },
});

const boundPlan = (planId: string) => ({
  planId,
  delivery: "JOIN" as const,
  plan: { name: "Plan", status: "ACTIVE" as const, deletedAt: null },
});

const decide = (subscriptions: CoverCandidate[]) =>
  saleDecisionOf(
    {
      price: {
        amountCents: 120_000,
        currency: "UAH",
        autoRenew: true,
        isActive: true,
        product: {
          isActive: true,
          deletedAt: null,
          plans: [boundPlan(STRENGTH), boundPlan(RUNNING)],
        },
      },
      productId: "clz00000000000000000prd1",
      autoRenew: false,
      ownState: null,
      subscriptions,
    },
    NOW,
  );

describe("the sale of a product of two plans", () => {
  it.each([
    ["nothing is paid", [], []],
    ["one plan of two is paid", [cover("first", [STRENGTH])], [STRENGTH]],
    [
      "one plan of two is paid twice",
      [cover("first", [STRENGTH]), cover("second", [STRENGTH])],
      [STRENGTH, STRENGTH],
    ],
  ])("stands when %s", (_name, subscriptions, paidPlanIds) => {
    expect(decide(subscriptions)).toMatchObject({
      kind: "for-sale",
      purchaseKind: "NEW",
      alreadyPaid: paidPlanIds.map((planId) => ({ planId })),
    });
  });

  it("is refused when both plans are paid by two subscriptions", () => {
    expect(decide([cover("first", [STRENGTH]), cover("second", [RUNNING])])).toMatchObject({
      kind: "already-covered",
      coveredBy: [
        { planId: STRENGTH, subscriptionId: "first" },
        { planId: RUNNING, subscriptionId: "second" },
      ],
    });
  });
});
