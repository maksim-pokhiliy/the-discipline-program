import { EnrollmentStatus } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NotFoundError } from "@repo/errors";

import { prisma } from "../../../db/client";
import {
  ABSOLUTE_LOAD_KG,
  bindSubscription,
  buildExpired,
  buildLiveOneOff,
  CLOSED_SUBSCRIPTIONS,
  createRiddenPlan,
  daysFromNow,
  LOGGED_LOAD_KG,
  logRiderHistory,
  ONE_RM_KG,
  OPEN_SUBSCRIPTIONS,
  type RiddenPlan,
} from "../../../test/access-fixtures";
import { requireOpenSession } from "../../../test/access-narrowing";
import { cleanup, cleanupRaw, createTestUser } from "../../../test/helpers";
import { recordProgramReads } from "../../../test/program-reads";
import { type CleanupEntry } from "../../../test/schedule-helpers";

import { lmsSessionDetailApi } from "./session-detail";

const AFTER_THIS_WEEK = 8;

const tracked: CleanupEntry[] = [];

const track = <T extends { toCleanup: CleanupEntry[] }>(fixture: T): T => {
  tracked.push(...fixture.toCleanup);

  return fixture;
};

const closePlan = async (plan: RiddenPlan): Promise<void> => {
  track(await bindSubscription(plan.riderId, [plan.enrollmentId], buildExpired()));
};

const readRefusal = async (userId: string, sessionId: string): Promise<NotFoundError> => {
  const outcome: unknown = await lmsSessionDetailApi
    .getDetail(userId, sessionId)
    .catch((error: unknown) => error);

  if (!(outcome instanceof NotFoundError)) {
    throw new Error(`expected a not-found answer, got ${JSON.stringify(outcome)}`);
  }

  return outcome;
};

const expectPlainNotFound = (error: NotFoundError): void => {
  expect(error.message).toBe("Session not found");
  expect(error.statusCode).toBe(404);
  expect(error.details).toBeUndefined();
};

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanup(...tracked.splice(0));
});

describe("lmsSessionDetailApi.getDetail behind the access gate", () => {
  it("names the plan of a closed session and carries none of its program", async () => {
    const plan = track(await createRiddenPlan());

    track(await logRiderHistory(plan));

    const served = JSON.stringify(
      await lmsSessionDetailApi.getDetail(plan.riderId, plan.sessionId),
    );
    const program = [
      plan.sessionId,
      plan.sessionTitle,
      plan.blockId,
      plan.schemaHeader,
      plan.movement,
      String(ABSOLUTE_LOAD_KG),
      String(LOGGED_LOAD_KG),
    ];

    for (const value of program) {
      expect(served).toContain(value);
    }

    await closePlan(plan);

    const response = await lmsSessionDetailApi.getDetail(plan.riderId, plan.sessionId);
    const serialized = JSON.stringify(response);

    expect(response).toStrictEqual({ access: "CLOSED", planTitle: plan.planTitle });

    const neverServed = [
      ...program,
      String(ONE_RM_KG),
      plan.exerciseId,
      plan.dayTitle,
      plan.weekStart.toISOString().slice(0, 10),
    ];

    for (const value of neverServed) {
      expect(serialized).not.toContain(value);
    }
  });

  it("serves an open session with its blocks", async () => {
    const plan = track(await createRiddenPlan());

    const detail = requireOpenSession(
      await lmsSessionDetailApi.getDetail(plan.riderId, plan.sessionId),
    );
    const schemaIds = detail.blocks.flatMap((block) =>
      block.items.flatMap((item) => (item.kind === "schema" ? [item.schema.schemaId] : [])),
    );

    expect(detail.access).toBe("OPEN");
    expect(detail.session).toMatchObject({
      sessionId: plan.sessionId,
      title: plan.sessionTitle,
      done: false,
      completedAt: null,
    });
    expect(schemaIds).toEqual([plan.plainSchemaId, plan.loadBenchmarkId, plan.roundsBenchmarkId]);
  });

  it("serves an open session before the boarding week when the past is not hidden", async () => {
    const plan = track(await createRiddenPlan({ boardedAt: daysFromNow(AFTER_THIS_WEEK) }));

    const detail = requireOpenSession(
      await lmsSessionDetailApi.getDetail(plan.riderId, plan.sessionId),
    );

    expect(detail.session).toMatchObject({
      sessionId: plan.sessionId,
      title: plan.sessionTitle,
    });
    expect(detail.blocks).toHaveLength(1);
  });

  it.each(OPEN_SUBSCRIPTIONS)("opens the session behind %s", async (_name, buildForm) => {
    const plan = track(await createRiddenPlan());

    track(await bindSubscription(plan.riderId, [plan.enrollmentId], buildForm()));

    const detail = requireOpenSession(
      await lmsSessionDetailApi.getDetail(plan.riderId, plan.sessionId),
    );

    expect(detail.blocks).toHaveLength(1);
  });

  it.each(CLOSED_SUBSCRIPTIONS)("closes the session behind %s", async (_name, buildForm) => {
    const plan = track(await createRiddenPlan());

    track(await bindSubscription(plan.riderId, [plan.enrollmentId], buildForm()));

    expect(await lmsSessionDetailApi.getDetail(plan.riderId, plan.sessionId)).toStrictEqual({
      access: "CLOSED",
      planTitle: plan.planTitle,
    });
  });

  it("serves the session of an open plan beside a closed one", async () => {
    const open = track(await createRiddenPlan());
    const closed = track(await createRiddenPlan({ coach: open.coach, riderId: open.riderId }));

    const before = await lmsSessionDetailApi.getDetail(open.riderId, open.sessionId);

    await closePlan(closed);

    expect(await lmsSessionDetailApi.getDetail(open.riderId, open.sessionId)).toEqual(before);
    expect(await lmsSessionDetailApi.getDetail(open.riderId, closed.sessionId)).toStrictEqual({
      access: "CLOSED",
      planTitle: closed.planTitle,
    });
  });
});

describe("lmsSessionDetailApi.getDetail not found", () => {
  it("answers a missing session", async () => {
    const user = await createTestUser();

    tracked.push({ table: "user", id: user.id });

    expectPlainNotFound(await readRefusal(user.id, "clz0000000000000000000404"));
  });

  it("answers an athlete without an enrollment", async () => {
    const plan = track(await createRiddenPlan());
    const stranger = await createTestUser();

    tracked.push({ table: "user", id: stranger.id });

    expectPlainNotFound(await readRefusal(stranger.id, plan.sessionId));
  });

  it.each([
    ["a paused enrollment", { status: EnrollmentStatus.PAUSED }, buildLiveOneOff],
    ["a paused enrollment, expired", { status: EnrollmentStatus.PAUSED }, buildExpired],
    ["a removed enrollment", { status: EnrollmentStatus.REMOVED }, buildLiveOneOff],
    ["a removed enrollment, expired", { status: EnrollmentStatus.REMOVED }, buildExpired],
    [
      "a session hidden before boarding",
      { hidePastBeforeBoarding: true, boardedAt: daysFromNow(AFTER_THIS_WEEK) },
      buildLiveOneOff,
    ],
    [
      "a session hidden before boarding, expired",
      { hidePastBeforeBoarding: true, boardedAt: daysFromNow(AFTER_THIS_WEEK) },
      buildExpired,
    ],
  ])("answers %s", async (_name, options, buildForm) => {
    const plan = track(await createRiddenPlan(options));

    track(await bindSubscription(plan.riderId, [plan.enrollmentId], buildForm()));

    expectPlainNotFound(await readRefusal(plan.riderId, plan.sessionId));
  });

  it.each([
    ["a live subscription", buildLiveOneOff],
    ["an expired subscription", buildExpired],
  ])("answers a session of a deleted plan with %s", async (_name, buildForm) => {
    const plan = track(await createRiddenPlan());

    track(await bindSubscription(plan.riderId, [plan.enrollmentId], buildForm()));
    await cleanupRaw.trainingPlan.update({
      where: { id: plan.planId },
      data: { deletedAt: new Date() },
    });

    expectPlainNotFound(await readRefusal(plan.riderId, plan.sessionId));
  });
});

describe("lmsSessionDetailApi.getDetail query budget for a closed session", () => {
  it("reads the session once and nothing of the athlete's history", async () => {
    const plan = track(await createRiddenPlan());

    track(await logRiderHistory(plan));
    await closePlan(plan);

    const sessions = vi.spyOn(prisma.session, "findUnique");
    const enrollments = vi.spyOn(prisma.planEnrollment, "findFirst");
    const historyReads = [
      vi.spyOn(prisma.performedSession, "findMany"),
      vi.spyOn(prisma.performedSession, "findFirst"),
      vi.spyOn(prisma.benchmarkResult, "findMany"),
      vi.spyOn(prisma.oneRMRecord, "findMany"),
      vi.spyOn(prisma.athleteProfile, "findUnique"),
      vi.spyOn(prisma.athleteProfile, "findFirst"),
    ];

    const response = await lmsSessionDetailApi.getDetail(plan.riderId, plan.sessionId);

    expect(response).toEqual({ access: "CLOSED", planTitle: plan.planTitle });
    expect(sessions).toHaveBeenCalledTimes(1);
    expect(enrollments).toHaveBeenCalledTimes(1);

    for (const read of historyReads) {
      expect(read).not.toHaveBeenCalled();
    }
  });

  it("reads none of the program from the database", async () => {
    const plan = track(await createRiddenPlan());

    await closePlan(plan);

    const collectReads = recordProgramReads();

    await lmsSessionDetailApi.getDetail(plan.riderId, plan.sessionId);

    const loaded = await collectReads();
    const program = [
      plan.sessionTitle,
      plan.dayTitle,
      plan.blockId,
      plan.plainSchemaId,
      plan.loadBenchmarkId,
      plan.roundsBenchmarkId,
      plan.schemaHeader,
      plan.exerciseId,
      plan.movement,
      String(ABSOLUTE_LOAD_KG),
    ];

    expect(loaded).toContain(plan.planTitle);
    expect(program.filter((value) => loaded.includes(value))).toEqual([]);
  });
});
