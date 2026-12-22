import { dayOfWeekValues } from "@repo/contracts/lms/_shared";
import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";
import {
  type DaySlotView,
  type OpenPlanTimetableView,
  type PlanTimetableResponse,
  type SessionCardView,
  TimetableSlotStatus,
  type WeekTimetableView,
} from "@repo/contracts/lms/plan-timetable";

import {
  addUtcDays,
  DAY_OF_WEEK_TO_PRISMA,
  DEFAULT_WORKOUT_TITLE,
  toUtcMidnight,
  weekMondayOfUtc,
} from "../_shared";

import {
  type OpenTimetablePlan,
  type TimetableDay,
  type TimetablePlan,
  type TimetableSession,
} from "./plan-timetable.types";

const DEFAULT_LANDING_WEEK_INDEX = 0;

const DAYS_PER_WEEK = dayOfWeekValues.length;

const MAX_TIMETABLE_WEEKS = 520;

type WeekSource = {
  startDate: Date;
  days: TimetableDay[];
};

type BuildPlanTimetableArgs = {
  plans: TimetablePlan[];
  performedSessionIds: Set<string>;
  tz: string;
  now: Date;
};

type SlotStatusArgs = {
  isToday: boolean;
  sessions: SessionCardView[];
};

const athleteTodayUtc = (now: Date, tz: string): Date => {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const [year = "0", month = "0", day = "0"] = formatter.format(now).split("-");

  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
};

const isRestSession = (session: TimetableSession): boolean => session.label?.rest === true;

const composeSlotTitle = (session: TimetableSession, day: TimetableDay | null): string =>
  session.label?.name ?? day?.label?.name ?? DEFAULT_WORKOUT_TITLE;

export const deriveSubtitle = (
  session: TimetableSession,
  day: TimetableDay | null,
): string | null => {
  const title = composeSlotTitle(session, day);
  const dayName = day?.label?.name ?? null;

  return dayName !== null && dayName !== title ? dayName : null;
};

export const computeSlotStatus = ({ isToday, sessions }: SlotStatusArgs): TimetableSlotStatus => {
  if (isToday) {
    return TimetableSlotStatus.TODAY;
  }

  if (sessions.length === 0) {
    return TimetableSlotStatus.REST;
  }

  if (sessions.every((session) => session.done)) {
    return TimetableSlotStatus.DONE;
  }

  return TimetableSlotStatus.TODO;
};

const buildSessionCards = (
  day: TimetableDay | null,
  performedSessionIds: Set<string>,
): SessionCardView[] => {
  if (day === null || day.label?.rest === true) {
    return [];
  }

  return day.sessions
    .filter((session) => !isRestSession(session))
    .map((session) => ({
      sessionId: session.id,
      title: composeSlotTitle(session, day),
      subtitle: deriveSubtitle(session, day),
      done: performedSessionIds.has(session.id),
    }));
};

const buildDaySlots = (
  week: WeekSource,
  performedSessionIds: Set<string>,
  todayUtc: Date,
): DaySlotView[] => {
  const monday = toUtcMidnight(week.startDate);
  const dayMap = new Map(week.days.map((day) => [day.dayOfWeek, day]));

  return dayOfWeekValues.map((dayOfWeek, offset) => {
    const date = addUtcDays(monday, offset);
    const day = dayMap.get(DAY_OF_WEEK_TO_PRISMA[dayOfWeek]) ?? null;
    const sessions = buildSessionCards(day, performedSessionIds);
    const isToday = date.getTime() === todayUtc.getTime();
    const isRestDay = day?.label?.rest === true;

    return {
      date,
      dayOfWeek,
      dayOfMonth: date.getUTCDate(),
      isToday,
      isRestDay,
      restLabel: isRestDay ? (day?.label?.name ?? null) : null,
      status: computeSlotStatus({ isToday, sessions }),
      sessions,
    };
  });
};

const computeWeekRange = (
  plan: OpenTimetablePlan,
  todayMonday: Date,
): { low: number; high: number } => {
  const todayTime = todayMonday.getTime();
  const contentMondays = plan.weeks.map((week) => weekMondayOfUtc(week.startDate).getTime());
  const forward = Math.max(todayTime, ...contentMondays);
  const back = plan.hidePastBeforeBoarding
    ? weekMondayOfUtc(plan.boardedAt).getTime()
    : Math.min(todayTime, ...contentMondays);

  return { low: Math.min(back, forward), high: forward };
};

const buildWeeks = (
  plan: OpenTimetablePlan,
  performedSessionIds: Set<string>,
  todayMonday: Date,
  todayUtc: Date,
): { weeks: WeekTimetableView[]; todayWeekIndex: number | null } => {
  const { low, high } = computeWeekRange(plan, todayMonday);
  const daysByMonday = new Map(
    plan.weeks.map((week) => [weekMondayOfUtc(week.startDate).getTime(), week.days]),
  );
  const weeks: WeekTimetableView[] = [];
  let todayWeekIndex: number | null = null;
  let cursor = low;

  while (cursor <= high && weeks.length < MAX_TIMETABLE_WEEKS) {
    const monday = new Date(cursor);
    const source: WeekSource = { startDate: monday, days: daysByMonday.get(cursor) ?? [] };
    const index = weeks.length;

    if (cursor === todayMonday.getTime()) {
      todayWeekIndex = index;
    }

    weeks.push({
      index,
      startDate: monday,
      days: buildDaySlots(source, performedSessionIds, todayUtc),
    });
    cursor = addUtcDays(monday, DAYS_PER_WEEK).getTime();
  }

  return { weeks, todayWeekIndex };
};

const buildOpenPlan = (
  plan: OpenTimetablePlan,
  performedSessionIds: Set<string>,
  todayMonday: Date,
  todayUtc: Date,
): OpenPlanTimetableView => {
  const { weeks, todayWeekIndex } = buildWeeks(plan, performedSessionIds, todayMonday, todayUtc);

  return {
    access: EnrollmentAccess.OPEN,
    planId: plan.planId,
    planTitle: plan.planTitle,
    todayWeekIndex,
    landingWeekIndex: todayWeekIndex ?? DEFAULT_LANDING_WEEK_INDEX,
    weeks,
  };
};

export const buildPlanTimetable = ({
  plans,
  performedSessionIds,
  tz,
  now,
}: BuildPlanTimetableArgs): PlanTimetableResponse => {
  const todayUtc = athleteTodayUtc(now, tz);
  const todayMonday = weekMondayOfUtc(todayUtc);

  return {
    plans: plans.map((plan) => {
      if (plan.access === EnrollmentAccess.CLOSED) {
        throw new Error("buildPlanTimetable is not implemented for a closed plan");
      }

      return buildOpenPlan(plan, performedSessionIds, todayMonday, todayUtc);
    }),
  };
};
