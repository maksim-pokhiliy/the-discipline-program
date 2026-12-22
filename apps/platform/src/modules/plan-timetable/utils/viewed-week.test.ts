import { describe, expect, it } from "vitest";

import { buildOpenPlan } from "@app/test/timetable-fixtures";

import { clampWeekIndex, resolveViewedWeekIndex } from "./viewed-week";

const PLAN_ID = "plan-strength";
const plan = buildOpenPlan({
  planId: PLAN_ID,
  planTitle: "Strength Cycle",
  weekCount: 4,
  landingWeekIndex: 2,
});

describe("clampWeekIndex", () => {
  it.each([
    { index: -1, weekCount: 4, expected: 0 },
    { index: 3, weekCount: 4, expected: 3 },
    { index: 4, weekCount: 4, expected: 3 },
    { index: 2, weekCount: 0, expected: 0 },
  ])("puts $index of $weekCount weeks at $expected", ({ index, weekCount, expected }) => {
    expect(clampWeekIndex(index, weekCount)).toBe(expected);
  });
});

describe("resolveViewedWeekIndex", () => {
  it("starts on the landing week", () => {
    expect(resolveViewedWeekIndex(plan, { "plan-engine": 1 })).toBe(2);
  });

  it("keeps the week he was viewing, the first one included", () => {
    expect(resolveViewedWeekIndex(plan, { [PLAN_ID]: 0 })).toBe(0);
  });

  it("falls back to the last week when the viewed one has left the plan", () => {
    expect(resolveViewedWeekIndex(plan, { [PLAN_ID]: 9 })).toBe(3);
  });
});
