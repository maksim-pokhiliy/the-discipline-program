import { DayOfWeek, EnrollmentStatus } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type PlanTimetableResponse } from "@repo/contracts/lms/plan-timetable";

import { prisma } from "../../../db/client";
import {
  bindSubscription,
  buildExpired,
  buildLiveOneOff,
  CLOSED_SUBSCRIPTIONS,
  createRiddenPlan,
  daysFromNow,
  logRiderHistory,
  OPEN_SUBSCRIPTIONS,
  type RiddenPlan,
} from "../../../test/access-fixtures";
import { requireOpenPlan } from "../../../test/access-narrowing";
import { cleanup, cleanupRaw, createTestCoach } from "../../../test/helpers";
import { recordProgramReads } from "../../../test/program-reads";
import {
  type CleanupEntry,
  createTestDay,
  createTestSession,
  createTestWeek,
} from "../../../test/schedule-helpers";
import { MS_PER_DAY } from "../../../utils/date-helpers";

import { lmsPlanTimetableApi } from "./plan-timetable";

const DAYS_IN_WEEK = 7;

const tracked: CleanupEntry[] = [];

const track = <T extends { toCleanup: CleanupEntry[] }>(fixture: T): T => {
  tracked.push(...fixture.toCleanup);

  return fixture;
};

const closePlans = async (...plans: RiddenPlan[]): Promise<void> => {
  for (const plan of plans) {
    track(await bindSubscription(plan.riderId, [plan.enrollmentId], buildExpired()));
  }
};

const closedView = (plan: RiddenPlan) => ({
  access: "CLOSED",
  planId: plan.planId,
  planTitle: plan.planTitle,
});

const isoDay = (date: Date): string => date.toISOString().slice(0, 10);

const spyOnReads = () => ({
  enrollments: vi.spyOn(prisma.planEnrollment, "findMany"),
  weeks: vi.spyOn(prisma.week, "findMany"),
  performed: vi.spyOn(prisma.performedSession, "findMany"),
  users: vi.spyOn(prisma.user, "findUnique"),
});

const getTimetable = (userId: string): Promise<PlanTimetableResponse> =>
  lmsPlanTimetableApi.getTimetable(userId);

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanup(...tracked.splice(0));
});

describe("lmsPlanTimetableApi.getTimetable behind the access gate", () => {
  it("names a closed plan and carries none of its program", async () => {
    const plan = track(await createRiddenPlan());

    track(await logRiderHistory(plan));

    const served = JSON.stringify(await getTimetable(plan.riderId));
    const program = [plan.sessionId, plan.sessionTitle, plan.dayTitle, isoDay(plan.weekStart)];

    for (const value of program) {
      expect(served).toContain(value);
    }

    await closePlans(plan);

    const response = await getTimetable(plan.riderId);
    const serialized = JSON.stringify(response);

    expect(response).toStrictEqual({ plans: [closedView(plan)] });

    for (const value of [...program, plan.weekId, plan.dayId]) {
      expect(serialized).not.toContain(value);
    }
  });

  it("serves an enrollment without a subscription as an open plan", async () => {
    const ridden = track(await createRiddenPlan());

    const { plans } = await getTimetable(ridden.riderId);
    const plan = requireOpenPlan(plans[0]);

    expect(plans).toHaveLength(1);
    expect(plan).toMatchObject({
      access: "OPEN",
      planId: ridden.planId,
      planTitle: ridden.planTitle,
      todayWeekIndex: 0,
      landingWeekIndex: 0,
    });
    expect(plan.weeks).toHaveLength(1);
    expect(plan.weeks[0]?.days).toHaveLength(DAYS_IN_WEEK);
    expect(plan.weeks[0]?.days[0]?.sessions).toEqual([
      {
        sessionId: ridden.sessionId,
        title: ridden.sessionTitle,
        subtitle: ridden.dayTitle,
        done: false,
      },
    ]);
  });

  it.each([
    ["the closed plan boarded last", -1, -8],
    ["the open plan boarded last", -8, -1],
  ])(
    "serves the open plan whole beside a closed one, %s",
    async (_order, closedBoarding, openBoarding) => {
      const open = track(await createRiddenPlan({ boardedAt: daysFromNow(openBoarding) }));

      track(await logRiderHistory(open));

      const alone = await getTimetable(open.riderId);
      const openView = requireOpenPlan(alone.plans[0]);

      expect(openView.weeks.flatMap((week) => week.days).flatMap((day) => day.sessions)).toEqual([
        expect.objectContaining({ sessionId: open.sessionId, done: true }),
      ]);

      const closed = track(
        await createRiddenPlan({
          coach: open.coach,
          riderId: open.riderId,
          boardedAt: daysFromNow(closedBoarding),
        }),
      );

      await closePlans(closed);

      const { plans } = await getTimetable(open.riderId);

      expect(plans).toEqual(
        closedBoarding > openBoarding
          ? [closedView(closed), openView]
          : [openView, closedView(closed)],
      );
    },
  );

  it("serves each of two open plans its own weeks and sessions", async () => {
    const first = track(await createRiddenPlan({ boardedAt: daysFromNow(-1) }));
    const second = track(
      await createRiddenPlan({
        coach: first.coach,
        riderId: first.riderId,
        boardedAt: daysFromNow(-8),
      }),
    );
    const lastWeekStart = new Date(second.weekStart.getTime() - DAYS_IN_WEEK * MS_PER_DAY);
    const lastWeek = track(await createTestWeek(second.planId, { startDate: lastWeekStart }));
    const lastDay = track(await createTestDay(lastWeek.week.id, { dayOfWeek: DayOfWeek.MONDAY }));
    const lastSession = track(await createTestSession(lastDay.day.id));

    const { plans } = await getTimetable(first.riderId);
    const served = plans.map((plan) => ({
      planId: plan.planId,
      weeks: requireOpenPlan(plan).weeks.map((week) => ({
        startDate: week.startDate,
        sessionIds: week.days.flatMap((day) => day.sessions.map((card) => card.sessionId)),
      })),
    }));

    expect(served).toEqual([
      {
        planId: first.planId,
        weeks: [{ startDate: first.weekStart, sessionIds: [first.sessionId] }],
      },
      {
        planId: second.planId,
        weeks: [
          { startDate: lastWeekStart, sessionIds: [lastSession.session.id] },
          { startDate: second.weekStart, sessionIds: [second.sessionId] },
        ],
      },
    ]);
  });

  it.each(OPEN_SUBSCRIPTIONS)("opens the plan behind %s", async (_name, buildForm) => {
    const ridden = track(await createRiddenPlan());

    track(await bindSubscription(ridden.riderId, [ridden.enrollmentId], buildForm()));

    const { plans } = await getTimetable(ridden.riderId);
    const [week] = requireOpenPlan(plans[0]).weeks;

    expect(week?.days[0]?.sessions.map((card) => card.sessionId)).toEqual([ridden.sessionId]);
  });

  it.each(CLOSED_SUBSCRIPTIONS)("closes the plan behind %s", async (_name, buildForm) => {
    const ridden = track(await createRiddenPlan());

    track(await bindSubscription(ridden.riderId, [ridden.enrollmentId], buildForm()));

    expect(await getTimetable(ridden.riderId)).toStrictEqual({ plans: [closedView(ridden)] });
  });

  it("closes both plans behind one lapsed subscription", async () => {
    const newer = track(await createRiddenPlan({ boardedAt: daysFromNow(-1) }));
    const older = track(
      await createRiddenPlan({
        coach: newer.coach,
        riderId: newer.riderId,
        boardedAt: daysFromNow(-8),
      }),
    );

    track(
      await bindSubscription(
        newer.riderId,
        [newer.enrollmentId, older.enrollmentId],
        buildExpired(),
      ),
    );

    expect(await getTimetable(newer.riderId)).toStrictEqual({
      plans: [closedView(newer), closedView(older)],
    });
  });

  it.each([
    ["a paused enrollment with a live subscription", EnrollmentStatus.PAUSED, buildLiveOneOff],
    ["a paused enrollment with an expired subscription", EnrollmentStatus.PAUSED, buildExpired],
    ["a removed enrollment with a live subscription", EnrollmentStatus.REMOVED, buildLiveOneOff],
    ["a removed enrollment with an expired subscription", EnrollmentStatus.REMOVED, buildExpired],
  ])("leaves out %s", async (_name, status, buildForm) => {
    const ridden = track(await createRiddenPlan({ status }));

    track(await bindSubscription(ridden.riderId, [ridden.enrollmentId], buildForm()));

    expect(await getTimetable(ridden.riderId)).toEqual({ plans: [] });
  });

  it.each([
    ["a live subscription", buildLiveOneOff],
    ["an expired subscription", buildExpired],
  ])("leaves out a deleted plan with %s", async (_name, buildForm) => {
    const ridden = track(await createRiddenPlan());

    track(await bindSubscription(ridden.riderId, [ridden.enrollmentId], buildForm()));
    await cleanupRaw.trainingPlan.update({
      where: { id: ridden.planId },
      data: { deletedAt: new Date() },
    });

    expect(await getTimetable(ridden.riderId)).toEqual({ plans: [] });
  });

  it("closes the plan of a coach who rides it on a lapsed subscription", async () => {
    const rider = await createTestCoach();

    tracked.push(
      { table: "user", id: rider.user.id },
      { table: "coachProfile", id: rider.profile.id },
    );

    const ridden = track(await createRiddenPlan({ riderId: rider.user.id }));

    await closePlans(ridden);

    expect(await getTimetable(rider.user.id)).toStrictEqual({ plans: [closedView(ridden)] });
  });

  it("leaves the enrollment of a closed plan untouched", async () => {
    const ridden = track(await createRiddenPlan());

    await closePlans(ridden);

    const readEnrollment = () =>
      cleanupRaw.planEnrollment.findUniqueOrThrow({ where: { id: ridden.enrollmentId } });
    const before = await readEnrollment();
    const { plans } = await getTimetable(ridden.riderId);

    expect(plans).toEqual([closedView(ridden)]);
    expect(await readEnrollment()).toEqual(before);
  });
});

describe("lmsPlanTimetableApi.getTimetable query budget", () => {
  it("reads the weeks of two open plans in one query", async () => {
    const first = track(await createRiddenPlan());

    track(await createRiddenPlan({ coach: first.coach, riderId: first.riderId }));

    const reads = spyOnReads();
    const { plans } = await getTimetable(first.riderId);

    expect(plans).toHaveLength(2);
    expect(reads.enrollments).toHaveBeenCalledTimes(1);
    expect(reads.weeks).toHaveBeenCalledTimes(1);
    expect(reads.performed).toHaveBeenCalledTimes(1);
    expect(reads.users).toHaveBeenCalledTimes(1);
  });

  it("reads no week and no performed session when every plan is closed", async () => {
    const ridden = track(await createRiddenPlan());

    await closePlans(ridden);

    const reads = spyOnReads();
    const { plans } = await getTimetable(ridden.riderId);

    expect(plans).toEqual([closedView(ridden)]);
    expect(reads.enrollments).toHaveBeenCalledTimes(1);
    expect(reads.users).toHaveBeenCalledTimes(1);
    expect(reads.weeks).not.toHaveBeenCalled();
    expect(reads.performed).not.toHaveBeenCalled();
  });

  it("asks for the weeks of the open plan alone beside a closed one", async () => {
    const open = track(await createRiddenPlan());
    const closed = track(await createRiddenPlan({ coach: open.coach, riderId: open.riderId }));

    await closePlans(closed);

    const reads = spyOnReads();

    await getTimetable(open.riderId);

    const asked = JSON.stringify(reads.weeks.mock.calls);

    expect(reads.weeks).toHaveBeenCalledTimes(1);
    expect(asked).toContain(open.planId);
    expect(asked).not.toContain(closed.planId);
  });

  it("reads none of the program of a closed plan beside an open one", async () => {
    const open = track(await createRiddenPlan());
    const closed = track(await createRiddenPlan({ coach: open.coach, riderId: open.riderId }));

    await closePlans(closed);

    const collectReads = recordProgramReads();

    await getTimetable(open.riderId);

    const loaded = await collectReads();
    const program = [
      closed.dayId,
      closed.dayTitle,
      closed.sessionId,
      closed.sessionTitle,
      closed.blockId,
      closed.plainSchemaId,
      closed.loadBenchmarkId,
      closed.roundsBenchmarkId,
      closed.schemaHeader,
      closed.exerciseId,
      closed.movement,
    ];

    expect(loaded).toContain(closed.planTitle);
    expect(loaded).toContain(open.sessionId);
    expect(loaded).toContain(open.sessionTitle);
    expect(program.filter((value) => loaded.includes(value))).toEqual([]);
  });
});
