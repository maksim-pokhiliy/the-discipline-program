import { DayOfWeek, EnrollmentStatus, type Prisma, SubscriptionStatus } from "@prisma/client";

import { MS_PER_DAY, startOfWeekInTz } from "../utils/date-helpers";
import { toInputJson } from "../utils/to-input-json";

import { createTestSubscription } from "./billing-helpers";
import {
  cleanupRaw,
  createTestCoach,
  createTestExercise,
  createTestPlan,
  createTestProduct,
  createTestUser,
} from "./helpers";
import {
  type CleanupEntry,
  createTestBenchmarkResult,
  createTestDay,
  createTestEnrollment,
  createTestLabel,
  createTestOneRMRecord,
  createTestPerformedSession,
  createTestSession,
  createTestWeek,
} from "./schedule-helpers";

const TZ = "UTC";

export const ABSOLUTE_LOAD_KG = 137.25;
export const ONE_RM_KG = 151.75;
export const LOGGED_LOAD_KG = 142.5;

export const daysFromNow = (days: number): Date => new Date(Date.now() + days * MS_PER_DAY);

type SubscriptionForm = Pick<
  Prisma.SubscriptionUncheckedCreateInput,
  | "status"
  | "autoRenew"
  | "currentPeriodStart"
  | "currentPeriodEnd"
  | "graceEndsAt"
  | "canceledAt"
  | "endedAt"
>;

type SubscriptionFormCase = [name: string, buildForm: () => SubscriptionForm];

export const buildLiveOneOff = (): SubscriptionForm => ({
  status: SubscriptionStatus.ACTIVE,
  autoRenew: false,
  currentPeriodStart: daysFromNow(-10),
  currentPeriodEnd: daysFromNow(18),
  graceEndsAt: null,
  canceledAt: null,
  endedAt: null,
});

export const buildExpired = (): SubscriptionForm => ({
  status: SubscriptionStatus.EXPIRED,
  autoRenew: false,
  currentPeriodStart: daysFromNow(-60),
  currentPeriodEnd: daysFromNow(-32),
  graceEndsAt: null,
  canceledAt: null,
  endedAt: daysFromNow(-32),
});

export const buildInGrace = (): SubscriptionForm => ({
  status: SubscriptionStatus.PAST_DUE,
  autoRenew: true,
  currentPeriodStart: daysFromNow(-40),
  currentPeriodEnd: daysFromNow(-12),
  graceEndsAt: daysFromNow(10),
  canceledAt: null,
  endedAt: null,
});

export const buildCanceledBeforeItsEnd = (): SubscriptionForm => ({
  ...buildLiveOneOff(),
  status: SubscriptionStatus.CANCELED,
  autoRenew: true,
  canceledAt: daysFromNow(-5),
});

export const buildLapsedOneOff = (): SubscriptionForm => ({
  ...buildLiveOneOff(),
  currentPeriodStart: daysFromNow(-60),
  currentPeriodEnd: daysFromNow(-32),
});

export const buildLapsedCanceled = (): SubscriptionForm => ({
  ...buildCanceledBeforeItsEnd(),
  currentPeriodStart: daysFromNow(-60),
  currentPeriodEnd: daysFromNow(-32),
  canceledAt: daysFromNow(-40),
});

export const OPEN_SUBSCRIPTIONS: SubscriptionFormCase[] = [
  [
    "an auto-renewing subscription past its period end",
    () => ({
      ...buildLiveOneOff(),
      autoRenew: true,
      currentPeriodStart: daysFromNow(-60),
      currentPeriodEnd: daysFromNow(-32),
    }),
  ],
  ["a one-off subscription before its period end", buildLiveOneOff],
  ["a past-due subscription in its grace", buildInGrace],
  ["a cancelled subscription before its period end", buildCanceledBeforeItsEnd],
];

export const CLOSED_SUBSCRIPTIONS: SubscriptionFormCase[] = [
  ["a one-off subscription past its period end", buildLapsedOneOff],
  [
    "a past-due subscription past its grace",
    () => ({ ...buildInGrace(), graceEndsAt: daysFromNow(-8) }),
  ],
  ["a cancelled subscription past its period end", buildLapsedCanceled],
  ["an expired subscription", buildExpired],
];

type TestCoach = Awaited<ReturnType<typeof createTestCoach>>;

type RiddenPlanOptions = {
  coach?: TestCoach;
  riderId?: string;
  boardedAt?: Date;
  status?: EnrollmentStatus;
  hidePastBeforeBoarding?: boolean;
};

export type RiddenPlan = {
  coach: TestCoach;
  riderId: string;
  planId: string;
  planTitle: string;
  enrollmentId: string;
  weekId: string;
  weekStart: Date;
  dayId: string;
  dayTitle: string;
  sessionId: string;
  sessionTitle: string;
  blockId: string;
  plainSchemaId: string;
  loadBenchmarkId: string;
  roundsBenchmarkId: string;
  schemaHeader: string;
  exerciseId: string;
  movement: string;
  toCleanup: CleanupEntry[];
};

export const createRiddenPlan = async (options: RiddenPlanOptions = {}): Promise<RiddenPlan> => {
  const toCleanup: CleanupEntry[] = [];
  const key = crypto.randomUUID().slice(0, 8);
  const coach = options.coach ?? (await createTestCoach());

  if (options.coach === undefined) {
    toCleanup.push(
      { table: "user", id: coach.user.id },
      { table: "coachProfile", id: coach.profile.id },
    );
  }

  let riderId = options.riderId;

  if (riderId === undefined) {
    riderId = (await createTestUser()).id;
    toCleanup.push({ table: "user", id: riderId });
  }

  const planTitle = `Ridden Programme ${key}`;
  const plan = await createTestPlan(coach.user.id, { name: planTitle, status: "ACTIVE" });

  toCleanup.push({ table: "trainingPlan", id: plan.id });

  const weekStart = startOfWeekInTz(new Date(), TZ);
  const { enrollment, ...enrollmentResult } = await createTestEnrollment(
    plan.id,
    riderId,
    coach.user.id,
    {
      boardedAt: options.boardedAt ?? weekStart,
      status: options.status ?? EnrollmentStatus.ACTIVE,
    },
  );

  toCleanup.push(...enrollmentResult.toCleanup);

  if (options.hidePastBeforeBoarding) {
    await cleanupRaw.planEnrollment.update({
      where: { id: enrollment.id },
      data: { hidePastBeforeBoarding: true },
    });
  }

  const dayLabel = await createTestLabel({ name: `Zephyr Day ${key}` });
  const sessionLabel = await createTestLabel({ name: `Quasar Session ${key}` });
  const movement = `Nebula Press ${key}`;
  const exercise = await createTestExercise({
    canonicalName: movement,
    canonicalNameLower: movement.toLowerCase(),
  });

  toCleanup.push(...dayLabel.toCleanup, ...sessionLabel.toCleanup, {
    table: "exercise",
    id: exercise.id,
  });

  const week = await createTestWeek(plan.id, { startDate: weekStart });
  const day = await createTestDay(week.week.id, {
    dayOfWeek: DayOfWeek.MONDAY,
    labelId: dayLabel.label.id,
  });
  const session = await createTestSession(day.day.id, { labelId: sessionLabel.label.id });

  toCleanup.push(...week.toCleanup, ...day.toCleanup, ...session.toCleanup);

  const block = await cleanupRaw.block.create({
    data: { sessionId: session.session.id, order: 0 },
  });
  const schemaHeader = `Pulsar Ladder ${key}`;
  const plainSchema = await cleanupRaw.schema.create({
    data: { blockId: block.id, order: 0, header: schemaHeader },
  });
  const loadBenchmark = await cleanupRaw.schema.create({
    data: {
      blockId: block.id,
      order: 1,
      composition: toInputJson({ benchmark: { resultType: "load" } }),
    },
  });
  const roundsBenchmark = await cleanupRaw.schema.create({
    data: {
      blockId: block.id,
      order: 2,
      composition: toInputJson({ benchmark: { resultType: "rounds_reps" } }),
    },
  });

  await cleanupRaw.schemaRow.createMany({
    data: [
      {
        schemaId: plainSchema.id,
        order: 0,
        exerciseId: exercise.id,
        load: toInputJson({ kind: "absolute", count: 1, kg: ABSOLUTE_LOAD_KG }),
      },
      {
        schemaId: plainSchema.id,
        order: 1,
        exerciseId: exercise.id,
        load: toInputJson({ kind: "percentage", value: 80, reference: { scope: "self" } }),
      },
      { schemaId: loadBenchmark.id, order: 0, exerciseId: exercise.id },
      { schemaId: roundsBenchmark.id, order: 0, exerciseId: exercise.id },
    ],
  });

  return {
    coach,
    riderId,
    planId: plan.id,
    planTitle,
    enrollmentId: enrollment.id,
    weekId: week.week.id,
    weekStart,
    dayId: day.day.id,
    dayTitle: dayLabel.label.name,
    sessionId: session.session.id,
    sessionTitle: sessionLabel.label.name,
    blockId: block.id,
    plainSchemaId: plainSchema.id,
    loadBenchmarkId: loadBenchmark.id,
    roundsBenchmarkId: roundsBenchmark.id,
    schemaHeader,
    exerciseId: exercise.id,
    movement,
    toCleanup,
  };
};

export const logRiderHistory = async (
  ridden: RiddenPlan,
): Promise<{ toCleanup: CleanupEntry[] }> => {
  const performed = await createTestPerformedSession(ridden.sessionId, ridden.riderId);
  const result = await createTestBenchmarkResult(ridden.riderId, ridden.loadBenchmarkId, {
    type: "load",
    kg: LOGGED_LOAD_KG,
  });
  const oneRM = await createTestOneRMRecord(ridden.riderId, ridden.exerciseId, {
    valueKg: ONE_RM_KG,
  });

  return {
    toCleanup: [...performed.toCleanup, ...result.toCleanup, ...oneRM.toCleanup],
  };
};

export const bindSubscription = async (
  riderId: string,
  enrollmentIds: string[],
  form: SubscriptionForm,
): Promise<{ subscriptionId: string; toCleanup: CleanupEntry[] }> => {
  const product = await createTestProduct();
  const subscription = await createTestSubscription(riderId, product.id, form);

  await cleanupRaw.planEnrollment.updateMany({
    where: { id: { in: enrollmentIds } },
    data: { subscriptionId: subscription.id },
  });

  return {
    subscriptionId: subscription.id,
    toCleanup: [
      { table: "product", id: product.id },
      { table: "subscription", id: subscription.id },
    ],
  };
};
