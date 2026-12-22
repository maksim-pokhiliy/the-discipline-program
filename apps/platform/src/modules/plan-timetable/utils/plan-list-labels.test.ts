import { describe, expect, it } from "vitest";

import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";

import { activePlansLabel, planPillLabel } from "./plan-list-labels";

const open = { access: EnrollmentAccess.OPEN, planTitle: "Strength Cycle" };
const closed = { access: EnrollmentAccess.CLOSED, planTitle: "Engine Block" };

describe("planPillLabel", () => {
  it("names an open plan by its title alone", () => {
    expect(planPillLabel(open)).toBe("Strength Cycle");
  });

  it("adds the mark to a closed plan", () => {
    expect(planPillLabel(closed)).toBe("Engine Block · Inactive");
  });
});

describe("activePlansLabel", () => {
  it.each([
    { name: "every open plan", plans: [open, open], expected: "2 active" },
    { name: "no closed plan", plans: [closed, open], expected: "1 active" },
    { name: "zero when all are closed", plans: [closed], expected: "0 active" },
  ])("counts $name", ({ plans, expected }) => {
    expect(activePlansLabel(plans)).toBe(expected);
  });
});
