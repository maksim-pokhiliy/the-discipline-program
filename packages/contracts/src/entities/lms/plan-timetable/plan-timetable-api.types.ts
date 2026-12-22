import { type z } from "zod";

import {
  type closedPlanTimetableViewSchema,
  type daySlotViewSchema,
  type openPlanTimetableViewSchema,
  type planTimetableResponseSchema,
  type planTimetableViewSchema,
  type sessionCardViewSchema,
  type weekTimetableViewSchema,
} from "./plan-timetable-api.schema";

export type SessionCardView = z.infer<typeof sessionCardViewSchema>;
export type DaySlotView = z.infer<typeof daySlotViewSchema>;
export type WeekTimetableView = z.infer<typeof weekTimetableViewSchema>;
export type OpenPlanTimetableView = z.infer<typeof openPlanTimetableViewSchema>;
export type ClosedPlanTimetableView = z.infer<typeof closedPlanTimetableViewSchema>;
export type PlanTimetableView = z.infer<typeof planTimetableViewSchema>;
export type PlanTimetableResponse = z.infer<typeof planTimetableResponseSchema>;
