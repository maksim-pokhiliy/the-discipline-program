import { type Prisma } from "@prisma/client";

import { EnrollmentAccess, EnrollmentStatus } from "@repo/contracts/lms/plan-enrollment";

import {
  enrollmentAccessSelect,
  isSubscriptionBacked,
  resolveEnrollmentAccess,
} from "../../authz/enrollment-access";
import { prisma } from "../../db/client";
import { ENROLLMENT_STATUS_MAP } from "../../mappers/lms";

const LIVE_AND_REMOVED = {} satisfies Prisma.DateTimeNullableFilter;

const linkedEnrollmentSelect = {
  planId: true,
  status: true,
  ...enrollmentAccessSelect,
} satisfies Prisma.PlanEnrollmentSelect;

type LinkedEnrollment = Prisma.PlanEnrollmentGetPayload<{ select: typeof linkedEnrollmentSelect }>;

type PlanStanding = "open" | "closed" | "withdrawn" | "ungated";

const IS_WITHHELD: Record<PlanStanding, boolean> = {
  open: false,
  closed: true,
  withdrawn: true,
  ungated: false,
};

export type ProgramAccess = { withheldPlanIds: string[]; isClosed: boolean };

const loadNewestEnrollments = (
  athleteId: string,
  link: Prisma.MobilePublishLinkWhereInput,
): Promise<LinkedEnrollment[]> =>
  prisma.planEnrollment.findMany({
    where: {
      athleteId,
      deletedAt: LIVE_AND_REMOVED,
      plan: { mobilePublishLinks: { some: link } },
    },
    orderBy: [{ createdAt: "desc" }, { deletedAt: { sort: "desc", nulls: "first" } }],
    distinct: ["planId"],
    select: linkedEnrollmentSelect,
  });

const standingOf = (enrollment: LinkedEnrollment, now: Date): PlanStanding => {
  if (ENROLLMENT_STATUS_MAP[enrollment.status] !== EnrollmentStatus.ACTIVE) {
    return isSubscriptionBacked(enrollment) ? "withdrawn" : "ungated";
  }

  return resolveEnrollmentAccess(enrollment, now) === EnrollmentAccess.OPEN ? "open" : "closed";
};

export const resolveProgramAccess = async (
  athleteId: string,
  link: Prisma.MobilePublishLinkWhereInput,
  now: Date,
): Promise<ProgramAccess> => {
  const enrollments = await loadNewestEnrollments(athleteId, link);
  const plans = enrollments.map((enrollment) => ({
    planId: enrollment.planId,
    standing: standingOf(enrollment, now),
  }));

  return {
    withheldPlanIds: plans
      .filter(({ standing }) => IS_WITHHELD[standing])
      .map(({ planId }) => planId),
    isClosed:
      plans.some(({ standing }) => standing === "closed") &&
      plans.every(({ standing }) => standing !== "open"),
  };
};
