import { describe, expect, it } from "vitest";

import { sessionDetailResponseSchema } from "./session-detail-api.schema";

const COMPLETED_ISO = "2026-06-18T12:00:00.000Z";

const SESSION_WIRE = {
  sessionId: "clz00000000000000000sess1",
  planTitle: "Strength Cycle",
  position: "Week 3 · Day 4 · Strength Cycle",
  title: "Heavy Back Squat",
  dayOfWeek: "THURSDAY",
  dayOfMonth: 18,
  summary: "1 block",
  done: true,
  completedAt: COMPLETED_ISO,
};

const BLOCKS = [
  {
    blockId: "clz00000000000000000blck1",
    label: "Strength",
    intensity: null,
    note: "Build gradually.",
    items: [],
  },
];

const PLAN_ID = "clz00000000000000000pln1";

const CLOSED_SESSION = { access: "CLOSED", planId: PLAN_ID, planTitle: "Strength Cycle" };

const isAccepted = (body: Record<string, unknown>): boolean =>
  sessionDetailResponseSchema.safeParse(body).success;

describe("sessionDetailResponseSchema access", () => {
  it("accepts an open session and coerces its completion date", () => {
    expect(
      sessionDetailResponseSchema.parse({ access: "OPEN", session: SESSION_WIRE, blocks: BLOCKS }),
    ).toEqual({
      access: "OPEN",
      session: { ...SESSION_WIRE, completedAt: new Date(COMPLETED_ISO) },
      blocks: BLOCKS,
    });
  });

  it("accepts a closed session of a plan's id and title alone", () => {
    expect(sessionDetailResponseSchema.parse(CLOSED_SESSION)).toEqual(CLOSED_SESSION);
  });

  it("strips a session and blocks a closed body carries", () => {
    expect(
      sessionDetailResponseSchema.parse({
        ...CLOSED_SESSION,
        session: SESSION_WIRE,
        blocks: BLOCKS,
      }),
    ).toEqual(CLOSED_SESSION);
  });

  it("rejects a body without access", () => {
    expect(isAccepted({ session: SESSION_WIRE, blocks: BLOCKS })).toBe(false);
    expect(isAccepted({ planId: PLAN_ID, planTitle: "Strength Cycle" })).toBe(false);
  });

  it("rejects an open body without blocks", () => {
    expect(isAccepted({ access: "OPEN", session: SESSION_WIRE })).toBe(false);
  });
});
