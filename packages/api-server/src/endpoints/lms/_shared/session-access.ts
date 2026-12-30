import { EnrollmentAccess, EnrollmentStatus } from "@repo/contracts/lms/plan-enrollment";
import { NotFoundError, SubscriptionInactiveError } from "@repo/errors";

import { enrollmentAccessSelect, resolveEnrollmentAccess } from "../../../authz/enrollment-access";
import { prisma } from "../../../db/client";
import { ENROLLMENT_STATUS_TO_PRISMA_MAP } from "../../../mappers/lms";

import { sessionAbsoluteDateFromParts, weekMondayOfUtc } from "./date";

const WRITE_REFUSED_MESSAGE = "Not saved. Your subscription is inactive.";

export type SessionAccess = { access: EnrollmentAccess; planId: string; planTitle: string };

export const resolveSessionAccess = async (
  sessionId: string,
  userId: string,
  now: Date,
): Promise<SessionAccess | null> => {
  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    select: {
      day: {
        select: {
          dayOfWeek: true,
          week: {
            select: {
              planId: true,
              startDate: true,
              plan: { select: { name: true, deletedAt: true } },
            },
          },
        },
      },
    },
  });

  if (session === null || session.day.week.plan.deletedAt !== null) {
    return null;
  }

  const { dayOfWeek, week } = session.day;

  const enrollment = await prisma.planEnrollment.findFirst({
    where: {
      planId: week.planId,
      athleteId: userId,
      status: ENROLLMENT_STATUS_TO_PRISMA_MAP[EnrollmentStatus.ACTIVE],
      deletedAt: null,
    },
    select: { boardedAt: true, hidePastBeforeBoarding: true, ...enrollmentAccessSelect },
  });

  if (enrollment === null) {
    return null;
  }

  const isHiddenBeforeBoarding =
    enrollment.hidePastBeforeBoarding &&
    sessionAbsoluteDateFromParts(week.startDate, dayOfWeek) < weekMondayOfUtc(enrollment.boardedAt);

  if (isHiddenBeforeBoarding) {
    return null;
  }

  return {
    access: resolveEnrollmentAccess(enrollment, now),
    planId: week.planId,
    planTitle: week.plan.name,
  };
};

export const assertSessionReachableByAthlete = async (
  sessionId: string,
  userId: string,
  now: Date,
): Promise<void> => {
  const reached = await resolveSessionAccess(sessionId, userId, now);

  if (reached === null) {
    throw new NotFoundError("Session not found", { sessionId });
  }

  if (reached.access === EnrollmentAccess.CLOSED) {
    throw new SubscriptionInactiveError(WRITE_REFUSED_MESSAGE, { sessionId });
  }
};
