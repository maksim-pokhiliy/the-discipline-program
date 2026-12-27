import { describe, expect, it } from "vitest";

import { type AlreadyPaidPlan } from "@repo/contracts/billing/purchase";

import { isEveryPlanPaid } from "./purchase-rules";

const STRENGTH = { planId: "clz00000000000000000pln1" };
const RUNNING = { planId: "clz00000000000000000pln2" };

const paid = ({ planId }: { planId: string }, subscriptionId: string): AlreadyPaidPlan => ({
  planId,
  planName: "Plan",
  subscriptionId,
  productId: "clz00000000000000000prd1",
  productTitle: "Everything",
});

const FIRST_ID = "clz00000000000000000sub1";
const SECOND_ID = "clz00000000000000000sub2";

describe("isEveryPlanPaid", () => {
  it.each([
    ["nothing is paid", [], false],
    ["one plan of two is paid", [paid(STRENGTH, FIRST_ID)], false],
    ["one plan of two is paid twice", [paid(STRENGTH, FIRST_ID), paid(STRENGTH, SECOND_ID)], false],
    [
      "both plans are paid by two subscriptions",
      [paid(STRENGTH, FIRST_ID), paid(RUNNING, SECOND_ID)],
      true,
    ],
  ])("answers for a product of two plans when %s", (_name, alreadyPaid, expected) => {
    expect(isEveryPlanPaid([STRENGTH, RUNNING], alreadyPaid)).toBe(expected);
  });
});
