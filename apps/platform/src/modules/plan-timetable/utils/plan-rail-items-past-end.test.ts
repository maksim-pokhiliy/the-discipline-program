import { describe, expect, it } from "vitest";

import { type WeekTimetableView } from "@repo/contracts/lms/plan-timetable";

import { buildOpenPlan } from "@app/test/timetable-fixtures";

import { buildPlanRailItems } from "./timetable-presentation";

const PLAN_ID = "plan-strength";
const WEEK_COUNT = 3;
const LAST_WEEK_INDEX = 2;

const withDoneSessions = (week: WeekTimetableView): WeekTimetableView => ({
  ...week,
  days: week.days.map((day) => ({
    ...day,
    sessions: day.sessions.map((session) => ({ ...session, done: true })),
  })),
});

const plan = buildOpenPlan({
  planId: PLAN_ID,
  planTitle: "Strength Cycle",
  weekCount: WEEK_COUNT,
});

const planWithLastWeekDone = {
  ...plan,
  weeks: plan.weeks.map((week) => (week.index === LAST_WEEK_INDEX ? withDoneSessions(week) : week)),
};

describe("buildPlanRailItems past the end of the plan", () => {
  it("shows the last week and its progress when the viewed week has left the plan", () => {
    const items = buildPlanRailItems([planWithLastWeekDone], { [PLAN_ID]: WEEK_COUNT }, PLAN_ID);

    expect(items).toMatchObject([
      { weekOf: "Week 3 of 3", progressText: "1 / 1 done", barPct: 100 },
    ]);
  });
});
