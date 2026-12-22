import { type Prisma } from "@prisma/client";

import { type EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";

export const enrollmentAccessSelect = {
  subscription: {
    select: { status: true, autoRenew: true, currentPeriodEnd: true, graceEndsAt: true },
  },
} satisfies Prisma.PlanEnrollmentSelect;

export type EnrollmentAccessInput = Prisma.PlanEnrollmentGetPayload<{
  select: typeof enrollmentAccessSelect;
}>;

export const resolveEnrollmentAccess = (
  _enrollment: EnrollmentAccessInput,
  _now: Date,
): EnrollmentAccess => {
  throw new Error("resolveEnrollmentAccess is not implemented");
};
