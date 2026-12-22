import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";
import {
  type ClosedPlanTimetableView,
  type OpenPlanTimetableView,
  TimetableSlotStatus,
  type WeekTimetableView,
} from "@repo/contracts/lms/plan-timetable";

const FIRST_MONDAY = { year: 2026, month: 5, day: 15 };
const DAYS_IN_WEEK = 7;

export const sessionTitleOf = (planId: string, index: number): string =>
  `Workout ${index + 1} of ${planId}`;

const buildWeek = (
  planId: string,
  index: number,
  todayWeekIndex: number | null,
): WeekTimetableView => {
  const startDate = new Date(
    Date.UTC(FIRST_MONDAY.year, FIRST_MONDAY.month, FIRST_MONDAY.day + index * DAYS_IN_WEEK),
  );
  const isToday = index === todayWeekIndex;

  return {
    index,
    startDate,
    days: [
      {
        date: startDate,
        dayOfWeek: "MONDAY",
        dayOfMonth: startDate.getUTCDate(),
        isToday,
        isRestDay: false,
        restLabel: null,
        status: isToday ? TimetableSlotStatus.TODAY : TimetableSlotStatus.TODO,
        sessions: [
          {
            sessionId: `${planId}-${index}`,
            title: sessionTitleOf(planId, index),
            subtitle: null,
            done: false,
          },
        ],
      },
    ],
  };
};

type OpenPlanOptions = {
  planId: string;
  planTitle: string;
  weekCount?: number;
  todayWeekIndex?: number | null;
  landingWeekIndex?: number;
};

export const buildOpenPlan = ({
  planId,
  planTitle,
  weekCount = 1,
  todayWeekIndex = 0,
  landingWeekIndex = 0,
}: OpenPlanOptions): OpenPlanTimetableView => ({
  access: EnrollmentAccess.OPEN,
  planId,
  planTitle,
  todayWeekIndex,
  landingWeekIndex,
  weeks: Array.from({ length: weekCount }, (_, index) => buildWeek(planId, index, todayWeekIndex)),
});

export const buildClosedPlan = (planId: string, planTitle: string): ClosedPlanTimetableView => ({
  access: EnrollmentAccess.CLOSED,
  planId,
  planTitle,
});
