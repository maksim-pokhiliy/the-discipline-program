import { EnrollmentStatus, Prisma, SubscriptionStatus } from "@prisma/client";

import type { LegacyProgramOutcome, LegacyShimIdentity } from "@repo/api-routes/legacy-shim";

import { createGetProgramApi } from "../endpoints/mobile-compat/get-program";
import type { LegacyProgramDto } from "../endpoints/mobile-compat/wire-schemas";
import { MS_PER_DAY } from "../utils/date-helpers";

import {
  type BillingFixtureIds,
  createTestSubscription,
  createTrackedBuyer,
  createTrackedPlan,
  createTrackedPlanCreator,
  createTrackedProduct,
} from "./billing-helpers";
import {
  LEGACY_LEVEL_PRO,
  LEGACY_PLAN_GENERAL,
  LEGACY_PLAN_INDIVIDUAL,
  LEGACY_ROLE_USER,
} from "./golden-fixture";
import { cleanupRaw, createTestLegacyIdentity, mintTestLegacyUserId } from "./helpers";

const CONTENT_HASH = "test-program-content-hash";

export const NOW = new Date("2026-12-10T12:00:00.000Z");

export const LONG_AGO = new Date("2026-07-01T09:00:00.000Z");
export const LATER = new Date("2026-08-01T09:00:00.000Z");
export const LATEST = new Date("2026-09-01T09:00:00.000Z");

export const utcDate = (value: string): Date => new Date(`${value}T00:00:00.000Z`);

const daysFrom = (now: Date, days: number): Date => new Date(now.getTime() + days * MS_PER_DAY);

export type AthleteKind = "GENERAL" | "INDIVIDUAL";

export const ATHLETE_KINDS: AthleteKind[] = ["GENERAL", "INDIVIDUAL"];

export type ProgramAthlete = {
  kind: AthleteKind;
  userId: string;
  email: string;
  tokenVersion: number;
  identity: LegacyShimIdentity;
};

type AthleteOptions = { legacyLevelId?: number; password?: string };

export const createProgramAthlete = async (
  ids: BillingFixtureIds,
  kind: AthleteKind,
  { legacyLevelId = LEGACY_LEVEL_PRO, password }: AthleteOptions = {},
): Promise<ProgramAthlete> => {
  const user = await createTrackedBuyer(ids);
  const legacy = {
    legacyUserId: mintTestLegacyUserId(),
    legacyRoleId: LEGACY_ROLE_USER,
    legacyPlanId: kind === "GENERAL" ? LEGACY_PLAN_GENERAL : LEGACY_PLAN_INDIVIDUAL,
    legacyLevelId,
  };

  await createTestLegacyIdentity(user.id, legacy);

  if (password !== undefined) {
    await cleanupRaw.user.update({ where: { id: user.id }, data: { password } });
  }

  return {
    kind,
    userId: user.id,
    email: user.email,
    tokenVersion: user.tokenVersion,
    identity: { userId: user.id, ...legacy },
  };
};

type PublishedDayInput = {
  date: string;
  legacyRowId: number;
  isRestDay: boolean | null;
  dailyProgram: Prisma.InputJsonValue | null;
  publishedAt: Date;
};

type DayOptions = { legacyRowId?: number; publishedAt?: Date };

const DEFAULT_ROW_ID = 41;

const dayOf = (
  date: string,
  content: Pick<PublishedDayInput, "isRestDay" | "dailyProgram">,
  { legacyRowId = DEFAULT_ROW_ID, publishedAt = LATER }: DayOptions,
): PublishedDayInput => ({ date, legacyRowId, publishedAt, ...content });

const programOf = (exercise: string) => ({
  dayTrainings: [{ trainingNumber: 1, blocks: [{ name: "WOD", exercises: [exercise] }] }],
});

export const trainingDay = (
  date: string,
  exercise: string,
  options: DayOptions = {},
): PublishedDayInput =>
  dayOf(date, { isRestDay: false, dailyProgram: programOf(exercise) }, options);

export const restDay = (date: string, options: DayOptions = {}): PublishedDayInput =>
  dayOf(date, { isRestDay: true, dailyProgram: null }, options);

export const contentlessDay = (date: string, options: DayOptions = {}): PublishedDayInput =>
  dayOf(date, { isRestDay: null, dailyProgram: null }, options);

export const corruptDay = (date: string, options: DayOptions = {}): PublishedDayInput =>
  dayOf(date, { isRestDay: false, dailyProgram: { dayTrainings: "none" } }, options);

type LinkOptions = { channel?: AthleteKind; namedAthleteId?: string };

const linkPlan = async (
  planId: string,
  athlete: ProgramAthlete,
  days: PublishedDayInput[] = [],
  { channel = athlete.kind, namedAthleteId = athlete.userId }: LinkOptions = {},
): Promise<void> => {
  const { legacyLevelId, legacyUserId } = athlete.identity;

  await cleanupRaw.mobilePublishLink.create({
    data: {
      planId,
      channel,
      ...(channel === "GENERAL" ? { legacyLevelId } : { legacyUserId, athleteId: namedAthleteId }),
      publishedDays: {
        create: days.map(({ date, dailyProgram, ...day }) => ({
          ...day,
          scheduledDate: utcDate(date),
          contentHash: CONTENT_HASH,
          dailyProgram: dailyProgram ?? Prisma.DbNull,
        })),
      },
    },
  });
};

export const createProgramPlan = async (ids: BillingFixtureIds): Promise<string> => {
  const creator = await createTrackedPlanCreator(ids);

  return (await createTrackedPlan(ids, creator.id)).id;
};

export const createLinkedPlan = async (
  ids: BillingFixtureIds,
  athlete: ProgramAthlete,
  days: PublishedDayInput[] = [],
  options: LinkOptions = {},
): Promise<string> => {
  const planId = await createProgramPlan(ids);

  await linkPlan(planId, athlete, days, options);

  return planId;
};

export const deletePlan = async (planId: string): Promise<void> => {
  await cleanupRaw.trainingPlan.update({ where: { id: planId }, data: { deletedAt: LATEST } });
};

export type SubscriptionForm = Pick<
  Prisma.SubscriptionUncheckedCreateInput,
  "status" | "autoRenew" | "currentPeriodStart" | "currentPeriodEnd"
> &
  Partial<Pick<Prisma.SubscriptionUncheckedCreateInput, "graceEndsAt" | "canceledAt" | "endedAt">>;

export const openSubscription = (now: Date = NOW): SubscriptionForm => ({
  status: SubscriptionStatus.ACTIVE,
  autoRenew: true,
  currentPeriodStart: daysFrom(now, -8),
  currentPeriodEnd: daysFrom(now, 20),
  graceEndsAt: null,
});

export const closedSubscription = (now: Date = NOW): SubscriptionForm => ({
  status: SubscriptionStatus.PAST_DUE,
  autoRenew: true,
  currentPeriodStart: daysFrom(now, -40),
  currentPeriodEnd: daysFrom(now, -12),
  graceEndsAt: daysFrom(now, -10),
});

export type EnrollmentForm = {
  status?: EnrollmentStatus;
  createdAt?: Date;
  boardedAt?: Date;
  deletedAt?: Date;
  subscription?: SubscriptionForm;
};

export const OPEN: EnrollmentForm = { subscription: openSubscription() };

export const CLOSED: EnrollmentForm = { subscription: closedSubscription() };

export const PAUSED: EnrollmentForm = { status: EnrollmentStatus.PAUSED };

export const REMOVED: EnrollmentForm = { status: EnrollmentStatus.REMOVED, deletedAt: LATEST };

type EnrolledAthlete = { enrollmentId: string; subscriptionId: string | null };

export const enroll = async (
  ids: BillingFixtureIds,
  planId: string,
  athlete: ProgramAthlete,
  {
    status = EnrollmentStatus.ACTIVE,
    createdAt = LONG_AGO,
    boardedAt = createdAt,
    ...form
  }: EnrollmentForm = {},
): Promise<EnrolledAthlete> => {
  const subscriptionId = form.subscription
    ? (
        await createTestSubscription(
          athlete.userId,
          (await createTrackedProduct(ids)).id,
          form.subscription,
        )
      ).id
    : null;
  const enrollment = await cleanupRaw.planEnrollment.create({
    data: {
      planId,
      athleteId: athlete.userId,
      enrolledById: athlete.userId,
      boardedAt,
      status,
      createdAt,
      deletedAt: form.deletedAt ?? null,
      subscriptionId,
    },
  });

  return { enrollmentId: enrollment.id, subscriptionId };
};

export const readProgram = (
  { identity }: ProgramAthlete,
  date: string,
  now: Date = NOW,
): Promise<LegacyProgramOutcome<LegacyProgramDto>> =>
  createGetProgramApi({ now: () => now }).getProgram(identity, identity.legacyUserId, date);

const kindKeyOf = ({ kind, identity }: ProgramAthlete) =>
  kind === "GENERAL"
    ? { trainingLevel: { id: LEGACY_LEVEL_PRO, name: "Pro" } }
    : { userId: identity.legacyUserId };

export const NO_PROGRAM = { kind: "not-found" };

export const servedTraining = (
  athlete: ProgramAthlete,
  date: string,
  exercise: string,
  id: number = DEFAULT_ROW_ID,
) => ({
  kind: "ok-json",
  payload: {
    id,
    scheduledDate: date,
    isRestDay: false,
    dailyProgram: programOf(exercise),
    ...kindKeyOf(athlete),
  },
});

export const textDay = (athlete: ProgramAthlete, date: string) => ({
  kind: "ok-json",
  payload: {
    id: 0,
    scheduledDate: date,
    isRestDay: false,
    dailyProgram: {
      dayTrainings: [
        {
          trainingNumber: 1,
          blocks: [{ name: "Subscription inactive", exercises: ["Program access is paused."] }],
        },
      ],
    },
    ...kindKeyOf(athlete),
  },
});
