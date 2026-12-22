import { EnrollmentAccess, EnrollmentStatus } from "@repo/contracts/lms/plan-enrollment";
import { type PlanTimetableResponse } from "@repo/contracts/lms/plan-timetable";

import { resolveEnrollmentAccess } from "../../../authz/guards";
import { prisma } from "../../../db/client";
import { ENROLLMENT_STATUS_TO_PRISMA_MAP } from "../../../mappers/lms";
import { findOrThrow } from "../../../utils";

import { buildPlanTimetable } from "./build-plan-timetable";
import {
  type TimetableEnrollment,
  timetableEnrollmentSelect,
  type TimetablePlan,
  type TimetableWeek,
  timetableWeekInclude,
} from "./plan-timetable.types";

const loadActiveEnrollments = (userId: string): Promise<TimetableEnrollment[]> =>
  prisma.planEnrollment.findMany({
    where: {
      athleteId: userId,
      status: ENROLLMENT_STATUS_TO_PRISMA_MAP[EnrollmentStatus.ACTIVE],
      deletedAt: null,
      plan: { deletedAt: null },
    },
    orderBy: { boardedAt: "desc" },
    select: timetableEnrollmentSelect,
  });

const loadWeeks = async (planIds: string[]): Promise<TimetableWeek[]> =>
  planIds.length === 0
    ? []
    : prisma.week.findMany({
        where: { planId: { in: planIds } },
        orderBy: { startDate: "asc" },
        include: timetableWeekInclude,
      });

const loadPerformedSessionIds = async (
  userId: string,
  weeks: TimetableWeek[],
): Promise<Set<string>> => {
  const sessionIds = weeks.flatMap((week) =>
    week.days.flatMap((day) => day.sessions.map((session) => session.id)),
  );

  if (sessionIds.length === 0) {
    return new Set();
  }

  const performed = await prisma.performedSession.findMany({
    where: { userId, sessionId: { in: sessionIds } },
    select: { sessionId: true },
  });

  return new Set(performed.map((entry) => entry.sessionId));
};

const toTimetablePlan = (
  { planId, plan, boardedAt, hidePastBeforeBoarding }: TimetableEnrollment,
  access: EnrollmentAccess,
  weeks: TimetableWeek[],
): TimetablePlan =>
  access === EnrollmentAccess.OPEN
    ? {
        access,
        planId,
        planTitle: plan.name,
        boardedAt,
        hidePastBeforeBoarding,
        weeks: weeks.filter((week) => week.planId === planId),
      }
    : { access, planId, planTitle: plan.name };

export const lmsPlanTimetableApi = {
  getTimetable: async (userId: string): Promise<PlanTimetableResponse> => {
    const user = await findOrThrow(
      prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }),
      "User",
    );

    const enrollments = await loadActiveEnrollments(userId);
    const now = new Date();
    const decided = enrollments.map((enrollment) => ({
      enrollment,
      access: resolveEnrollmentAccess(enrollment, now),
    }));
    const openPlanIds = decided
      .filter(({ access }) => access === EnrollmentAccess.OPEN)
      .map(({ enrollment }) => enrollment.planId);

    const weeks = await loadWeeks(openPlanIds);
    const performedSessionIds = await loadPerformedSessionIds(userId, weeks);

    return buildPlanTimetable({
      plans: decided.map(({ enrollment, access }) => toTimetablePlan(enrollment, access, weeks)),
      performedSessionIds,
      tz: user.timezone ?? "UTC",
      now,
    });
  },
};
