import { type Prisma } from "@prisma/client";

import { type EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";

import { enrollmentAccessSelect } from "../../../authz/guards";

const labelSelect = { select: { name: true, rest: true } } as const;

export const timetableEnrollmentSelect = {
  planId: true,
  boardedAt: true,
  hidePastBeforeBoarding: true,
  plan: { select: { name: true } },
  ...enrollmentAccessSelect,
} satisfies Prisma.PlanEnrollmentSelect;

export const timetableWeekInclude = {
  days: {
    include: {
      label: labelSelect,
      sessions: { orderBy: { order: "asc" }, include: { label: labelSelect } },
    },
  },
} satisfies Prisma.WeekInclude;

export const timetableInclude = {
  plan: {
    include: {
      weeks: { orderBy: { startDate: "asc" }, include: timetableWeekInclude },
    },
  },
} satisfies Prisma.PlanEnrollmentInclude;

export type TimetableEnrollment = Prisma.PlanEnrollmentGetPayload<{
  select: typeof timetableEnrollmentSelect;
}>;

export type TimetableWeek = Prisma.WeekGetPayload<{ include: typeof timetableWeekInclude }>;
export type TimetableDay = TimetableWeek["days"][number];
export type TimetableSession = TimetableDay["sessions"][number];

export type OpenTimetablePlan = {
  access: EnrollmentAccess.OPEN;
  planId: string;
  planTitle: string;
  boardedAt: Date;
  hidePastBeforeBoarding: boolean;
  weeks: TimetableWeek[];
};

export type ClosedTimetablePlan = {
  access: EnrollmentAccess.CLOSED;
  planId: string;
  planTitle: string;
};

export type TimetablePlan = OpenTimetablePlan | ClosedTimetablePlan;
