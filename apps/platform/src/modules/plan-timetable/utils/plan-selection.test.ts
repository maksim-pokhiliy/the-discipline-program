import { describe, expect, it } from "vitest";

import { buildClosedPlan, buildOpenPlan } from "@app/test/timetable-fixtures";

import { resolveSelectedPlan } from "./plan-selection";

const closed = buildClosedPlan("closed", "Closed Plan");
const otherClosed = buildClosedPlan("closed-too", "Other Closed Plan");
const empty = buildOpenPlan({ planId: "empty", planTitle: "Empty Plan", weekCount: 0 });
const open = buildOpenPlan({ planId: "open", planTitle: "Open Plan" });
const otherOpen = buildOpenPlan({ planId: "open-too", planTitle: "Other Open Plan" });

describe("resolveSelectedPlan", () => {
  it.each([
    ["the first open plan with weeks", [open, otherOpen], open],
    ["the first open plan with weeks after a closed one", [closed, open, otherOpen], open],
    ["the first open plan with weeks after an empty one", [empty, open], open],
    ["the first open plan when no open plan has weeks", [closed, empty], empty],
    ["the first plan when none is open", [closed, otherClosed], closed],
    ["nothing from an empty list", [], undefined],
  ])("defaults to %s", (_name, plans, expected) => {
    expect(resolveSelectedPlan(plans, null)).toBe(expected);
  });

  it("selects the picked plan although it is closed", () => {
    expect(resolveSelectedPlan([open, closed], "closed")).toBe(closed);
  });

  it("selects the picked plan although it has no weeks", () => {
    expect(resolveSelectedPlan([open, empty], "empty")).toBe(empty);
  });

  it("falls back to the default when the picked plan has left the list", () => {
    expect(resolveSelectedPlan([closed, open], "gone")).toBe(open);
  });
});
