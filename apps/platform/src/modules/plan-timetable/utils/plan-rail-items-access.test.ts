import { describe, expect, it } from "vitest";

import { buildClosedPlan, buildOpenPlan } from "@app/test/timetable-fixtures";

import { buildPlanRailItems } from "./timetable-presentation";

const open = buildOpenPlan({ planId: "open", planTitle: "Open Plan", weekCount: 3 });
const closed = buildClosedPlan("closed", "Closed Plan");

const openItem = {
  access: "OPEN",
  planId: "open",
  title: "Open Plan",
  weekOf: "Week 2 of 3",
  progressText: "0 / 1 done",
  barPct: 0,
};

describe("buildPlanRailItems by access", () => {
  it("gives an open plan its week and progress", () => {
    expect(buildPlanRailItems([open], { open: 1 }, "open")).toStrictEqual([
      { ...openItem, selected: true },
    ]);
  });

  it.each([
    ["selected", "closed", true],
    ["not selected", "open", false],
  ])("gives a closed plan its title alone when it is %s", (_name, selectedPlanId, selected) => {
    expect(buildPlanRailItems([closed, open], { open: 1 }, selectedPlanId)).toStrictEqual([
      { access: "CLOSED", planId: "closed", title: "Closed Plan", selected },
      { ...openItem, selected: !selected },
    ]);
  });
});
