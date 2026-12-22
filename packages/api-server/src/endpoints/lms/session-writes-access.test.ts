import { EnrollmentStatus } from "@prisma/client";
import { afterEach, describe, expect, it } from "vitest";

import { NotFoundError, SubscriptionInactiveError } from "@repo/errors";

import {
  bindSubscription,
  buildCanceledBeforeItsEnd,
  buildExpired,
  buildInGrace,
  buildLapsedCanceled,
  buildLapsedOneOff,
  buildLiveOneOff,
  CLOSED_SUBSCRIPTIONS,
  createRiddenPlan,
  daysFromNow,
  type RiddenPlan,
} from "../../test/access-fixtures";
import { cleanup, cleanupRaw, createTestUser } from "../../test/helpers";
import { type CleanupEntry } from "../../test/schedule-helpers";
import { MS_PER_DAY } from "../../utils/date-helpers";

import { lmsBenchmarkResultApi } from "./benchmark-result/admin";
import { lmsPerformedSessionApi } from "./performed-session/admin";

const REFUSAL = "Not saved. Your subscription is inactive.";
const MISSING_SESSION_ID = "clz0000000000000000000404";
const AFTER_THIS_WEEK = 8;
const LOAD_KG = 120;

const tracked: CleanupEntry[] = [];

const track = <T extends { toCleanup: CleanupEntry[] }>(fixture: T): T => {
  tracked.push(...fixture.toCleanup);

  return fixture;
};

const createSubscribedPlan = async (
  buildForm: typeof buildExpired,
  options: Parameters<typeof createRiddenPlan>[0] = {},
): Promise<RiddenPlan> => {
  const plan = track(await createRiddenPlan(options));

  track(await bindSubscription(plan.riderId, [plan.enrollmentId], buildForm()));

  return plan;
};

const logSession = (userId: string, sessionId: string, performedAt = new Date()) =>
  lmsPerformedSessionApi.create(userId, { sessionId, performedAt });

const logLoad = (userId: string, sessionId: string, plannedSchemaId: string) =>
  lmsBenchmarkResultApi.logBenchmarkResult(userId, sessionId, {
    plannedSchemaId,
    result: { type: "load", kg: LOAD_KG },
  });

const logRounds = (userId: string, sessionId: string, plannedSchemaId: string) =>
  lmsBenchmarkResultApi.logBenchmarkResult(userId, sessionId, {
    plannedSchemaId,
    result: { type: "rounds_reps", rounds: 7, reps: 3 },
  });

const outcomeOf = (write: Promise<unknown>): Promise<unknown> =>
  write.catch((error: unknown) => error);

const countStored = async (userId: string) => ({
  performedSessions: await cleanupRaw.performedSession.count({ where: { userId } }),
  benchmarkResults: await cleanupRaw.benchmarkResult.count({ where: { userId } }),
  oneRMRecords: await cleanupRaw.oneRMRecord.count({ where: { userId } }),
});

const forgetWrites = async (userId: string): Promise<void> => {
  await cleanupRaw.performedSession.deleteMany({ where: { userId } });
  await cleanupRaw.benchmarkResult.deleteMany({ where: { userId } });
  await cleanupRaw.oneRMRecord.deleteMany({ where: { userId } });
};

const NOTHING_STORED = { performedSessions: 0, benchmarkResults: 0, oneRMRecords: 0 };

const WRITES: [name: string, write: (userId: string, plan: RiddenPlan) => Promise<unknown>][] = [
  ["a performed session", (userId, plan) => logSession(userId, plan.sessionId)],
  ["a load result", (userId, plan) => logLoad(userId, plan.sessionId, plan.loadBenchmarkId)],
  ["a rounds result", (userId, plan) => logRounds(userId, plan.sessionId, plan.roundsBenchmarkId)],
];

const riders = new Set<string>();

const expectRefusedAsInactive = async (
  write: Promise<unknown>,
  plan: RiddenPlan,
): Promise<void> => {
  riders.add(plan.riderId);

  const outcome = await outcomeOf(write);

  expect(outcome).toBeInstanceOf(SubscriptionInactiveError);
  expect(outcome).toMatchObject({ message: REFUSAL, details: { sessionId: plan.sessionId } });
  expect(await countStored(plan.riderId)).toEqual(NOTHING_STORED);
};

const expectNotFound = async (
  write: Promise<unknown>,
  userId: string,
  sessionId: string,
): Promise<void> => {
  riders.add(userId);

  const outcome = await outcomeOf(write);

  expect(outcome).toBeInstanceOf(NotFoundError);
  expect(outcome).toMatchObject({ message: "Session not found" });
  expect((outcome as NotFoundError).details).toEqual({ sessionId });
  expect(await countStored(userId)).toEqual(NOTHING_STORED);
};

afterEach(async () => {
  for (const userId of riders) {
    await forgetWrites(userId);
  }

  riders.clear();
  await cleanup(...tracked.splice(0));
});

describe.each(WRITES)("writing %s", (_write, write) => {
  it.each(CLOSED_SUBSCRIPTIONS)(
    "is refused and leaves no row behind %s",
    async (_name, buildForm) => {
      const plan = await createSubscribedPlan(buildForm);

      await expectRefusedAsInactive(write(plan.riderId, plan), plan);
    },
  );

  it("answers a stranger with not found", async () => {
    const plan = await createSubscribedPlan(buildExpired);
    const stranger = await createTestUser();

    tracked.push({ table: "user", id: stranger.id });

    await expectNotFound(write(stranger.id, plan), stranger.id, plan.sessionId);
  });

  it("answers a missing session with not found", async () => {
    const plan = await createSubscribedPlan(buildExpired);

    await expectNotFound(
      write(plan.riderId, { ...plan, sessionId: MISSING_SESSION_ID }),
      plan.riderId,
      MISSING_SESSION_ID,
    );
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
  ])("answers %s with not found", async (_name, options, buildForm) => {
    const plan = await createSubscribedPlan(buildForm, options);

    await expectNotFound(write(plan.riderId, plan), plan.riderId, plan.sessionId);
  });

  it.each([
    ["a live subscription", buildLiveOneOff],
    ["an expired subscription", buildExpired],
  ])("answers a deleted plan with not found, %s", async (_name, buildForm) => {
    const plan = await createSubscribedPlan(buildForm);

    await cleanupRaw.trainingPlan.update({
      where: { id: plan.planId },
      data: { deletedAt: new Date() },
    });

    await expectNotFound(write(plan.riderId, plan), plan.riderId, plan.sessionId);
  });
});

describe("writing to a closed plan", () => {
  it("refuses a result of the wrong type as inactive", async () => {
    const plan = await createSubscribedPlan(buildExpired);

    await expectRefusedAsInactive(
      logRounds(plan.riderId, plan.sessionId, plan.loadBenchmarkId),
      plan,
    );
  });

  it.each([
    ["a one-off subscription", buildLapsedOneOff],
    ["a cancelled subscription", buildLapsedCanceled],
  ])("is not opened by a performedAt inside the paid period of %s", async (_name, buildForm) => {
    const plan = await createSubscribedPlan(buildForm);
    const { currentPeriodStart } = buildForm();
    const insideThePeriod = new Date(new Date(currentPeriodStart).getTime() + MS_PER_DAY);

    await expectRefusedAsInactive(logSession(plan.riderId, plan.sessionId, insideThePeriod), plan);
  });
});

describe("writing to an open plan", () => {
  it.each([
    ["without a subscription", null],
    ["before the end of a one-off period", buildLiveOneOff],
    ["in the grace", buildInGrace],
    ["before the end of a cancelled period", buildCanceledBeforeItsEnd],
  ])("stores the session and the results %s", async (_name, buildForm) => {
    const plan =
      buildForm === null ? track(await createRiddenPlan()) : await createSubscribedPlan(buildForm);
    const performedAt = daysFromNow(-1);

    riders.add(plan.riderId);

    const performed = await logSession(plan.riderId, plan.sessionId, performedAt);
    const load = await logLoad(plan.riderId, plan.sessionId, plan.loadBenchmarkId);
    const rounds = await logRounds(plan.riderId, plan.sessionId, plan.roundsBenchmarkId);

    expect(performed).toMatchObject({
      sessionId: plan.sessionId,
      userId: plan.riderId,
      performedAt,
    });
    expect(load).toMatchObject({
      plannedSchemaId: plan.loadBenchmarkId,
      result: { type: "load", kg: LOAD_KG },
    });
    expect(rounds).toMatchObject({
      plannedSchemaId: plan.roundsBenchmarkId,
      result: { type: "rounds_reps", rounds: 7, reps: 3 },
    });
    expect(await countStored(plan.riderId)).toEqual({
      performedSessions: 1,
      benchmarkResults: 2,
      oneRMRecords: 1,
    });

    const oneRM = await cleanupRaw.oneRMRecord.findFirstOrThrow({
      where: { userId: plan.riderId },
    });

    expect(oneRM.exerciseId).toBe(plan.exerciseId);
    expect(Number(oneRM.valueKg)).toBe(LOAD_KG);
  });

  it("stores the session and the results before the boarding week when the past is not hidden", async () => {
    const plan = track(await createRiddenPlan({ boardedAt: daysFromNow(AFTER_THIS_WEEK) }));

    riders.add(plan.riderId);

    const performed = await logSession(plan.riderId, plan.sessionId, daysFromNow(-1));
    const load = await logLoad(plan.riderId, plan.sessionId, plan.loadBenchmarkId);
    const rounds = await logRounds(plan.riderId, plan.sessionId, plan.roundsBenchmarkId);

    expect(performed).toMatchObject({ sessionId: plan.sessionId, userId: plan.riderId });
    expect(load).toMatchObject({ plannedSchemaId: plan.loadBenchmarkId });
    expect(rounds).toMatchObject({ plannedSchemaId: plan.roundsBenchmarkId });
    expect(await countStored(plan.riderId)).toEqual({
      performedSessions: 1,
      benchmarkResults: 2,
      oneRMRecords: 1,
    });
  });
});
