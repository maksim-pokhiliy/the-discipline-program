import { type OpenPlanTimetableView } from "@repo/contracts/lms/plan-timetable";

export const clampWeekIndex = (index: number, weekCount: number): number =>
  Math.min(Math.max(index, 0), Math.max(weekCount - 1, 0));

export const resolveViewedWeekIndex = (
  plan: OpenPlanTimetableView,
  viewedWeekByPlan: Record<string, number>,
): number =>
  clampWeekIndex(viewedWeekByPlan[plan.planId] ?? plan.landingWeekIndex, plan.weeks.length);
