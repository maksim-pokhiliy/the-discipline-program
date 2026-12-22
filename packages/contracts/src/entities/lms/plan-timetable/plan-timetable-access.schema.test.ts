import { describe, expect, it } from "vitest";

import { planTimetableResponseSchema } from "./plan-timetable-api.schema";

const OPEN_PLAN_ID = "clz00000000000000000fake1";
const CLOSED_PLAN_ID = "clz00000000000000000fake2";
const SESSION_ID = "clz00000000000000000fake3";
const MONDAY_ISO = "2026-06-15T00:00:00.000Z";

const OPEN_PLAN_WIRE = {
  access: "OPEN",
  planId: OPEN_PLAN_ID,
  planTitle: "Strength Cycle",
  todayWeekIndex: 0,
  landingWeekIndex: 0,
  weeks: [
    {
      index: 0,
      startDate: MONDAY_ISO,
      days: [
        {
          date: MONDAY_ISO,
          dayOfWeek: "MONDAY",
          dayOfMonth: 15,
          isToday: true,
          isRestDay: false,
          restLabel: null,
          status: "today",
          sessions: [
            { sessionId: SESSION_ID, title: "Back Squat", subtitle: "Lower body", done: false },
          ],
        },
      ],
    },
  ],
};

const OPEN_PLAN_PARSED = {
  ...OPEN_PLAN_WIRE,
  weeks: OPEN_PLAN_WIRE.weeks.map((week) => ({
    ...week,
    startDate: new Date(MONDAY_ISO),
    days: week.days.map((day) => ({ ...day, date: new Date(MONDAY_ISO) })),
  })),
};

const CLOSED_PLAN = { access: "CLOSED", planId: CLOSED_PLAN_ID, planTitle: "Engine Block" };

const without = (plan: Record<string, unknown>, field: string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(plan).filter(([key]) => key !== field));

const isAccepted = (plan: Record<string, unknown>): boolean =>
  planTimetableResponseSchema.safeParse({ plans: [plan] }).success;

describe("planTimetableResponseSchema access", () => {
  it.each([
    ["the closed plan first", [CLOSED_PLAN, OPEN_PLAN_WIRE], [CLOSED_PLAN, OPEN_PLAN_PARSED]],
    ["the open plan first", [OPEN_PLAN_WIRE, CLOSED_PLAN], [OPEN_PLAN_PARSED, CLOSED_PLAN]],
  ])("keeps an open and a closed plan whole and in order, %s", (_order, plans, expected) => {
    expect(planTimetableResponseSchema.parse({ plans })).toEqual({ plans: expected });
  });

  it("strips weeks and week indexes a closed plan carries", () => {
    const parsed = planTimetableResponseSchema.parse({
      plans: [
        {
          ...CLOSED_PLAN,
          weeks: OPEN_PLAN_WIRE.weeks,
          todayWeekIndex: 0,
          landingWeekIndex: 0,
        },
      ],
    });

    expect(parsed).toEqual({ plans: [CLOSED_PLAN] });
  });

  it("rejects a plan without access", () => {
    expect(isAccepted(OPEN_PLAN_WIRE)).toBe(true);
    expect(isAccepted(without(OPEN_PLAN_WIRE, "access"))).toBe(false);
    expect(isAccepted(without(CLOSED_PLAN, "access"))).toBe(false);
  });

  it("rejects a plan with an unknown access", () => {
    expect(isAccepted({ ...OPEN_PLAN_WIRE, access: "PAUSED" })).toBe(false);
  });

  it("rejects an open plan without weeks", () => {
    expect(isAccepted(without(OPEN_PLAN_WIRE, "weeks"))).toBe(false);
  });
});
