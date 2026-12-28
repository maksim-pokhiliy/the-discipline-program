import {
  EnrollmentStatus,
  type PlanEnrollment,
  type Prisma,
  type Subscription,
  type TrainingPlan,
  type User,
} from "@prisma/client";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestSubscription,
  createTrackedBuyer,
  createTrackedPlanCreator,
  createTrackedProduct,
} from "../../../../test/billing-helpers";
import { cleanupRaw, createTestPlan } from "../../../../test/helpers";

export const BOARDED_BEFORE = new Date("2026-03-02T00:00:00.000Z");
export const STATUS_SINCE = new Date("2026-03-05T08:00:00.000Z");
export const TODAY = new Date("2026-06-10T00:00:00.000Z");

type EnrollmentOverrides = Partial<Omit<Prisma.PlanEnrollmentUncheckedCreateInput, "planId">>;

export type EnrollmentStand = {
  createPlan: (
    overrides?: Partial<Prisma.TrainingPlanUncheckedCreateInput>,
  ) => Promise<TrainingPlan>;
  createAthlete: () => Promise<User>;
  createSubscription: (athleteId: string) => Promise<Subscription>;
  enroll: (
    plan: TrainingPlan,
    athlete: User,
    overrides?: EnrollmentOverrides,
  ) => Promise<PlanEnrollment>;
  cleanup: () => Promise<void>;
};

export const enrollmentData = (
  plan: TrainingPlan,
  athlete: User,
  overrides: EnrollmentOverrides = {},
): Prisma.PlanEnrollmentUncheckedCreateInput => ({
  planId: plan.id,
  athleteId: athlete.id,
  enrolledById: plan.creatorId,
  boardedAt: BOARDED_BEFORE,
  status: EnrollmentStatus.ACTIVE,
  statusChangedAt: STATUS_SINCE,
  ...overrides,
});

export const listEnrollments = (athleteId: string): Promise<PlanEnrollment[]> =>
  cleanupRaw.planEnrollment.findMany({ where: { athleteId }, orderBy: { createdAt: "asc" } });

export const createEnrollmentStand = (): EnrollmentStand => {
  const ids = createBillingFixtureIds();

  return {
    createPlan: async (overrides = {}) => {
      const creator = await createTrackedPlanCreator(ids);
      const plan = await createTestPlan(creator.id, { status: "ACTIVE", ...overrides });

      ids.planIds.push(plan.id);

      return plan;
    },
    createAthlete: () => createTrackedBuyer(ids),
    createSubscription: async (athleteId) => {
      const product = await createTrackedProduct(ids);

      return createTestSubscription(athleteId, product.id);
    },
    enroll: (plan, athlete, overrides) =>
      cleanupRaw.planEnrollment.create({ data: enrollmentData(plan, athlete, overrides) }),
    cleanup: () => cleanupBillingFixtures(ids),
  };
};
