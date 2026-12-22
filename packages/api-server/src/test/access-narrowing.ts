import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";
import {
  type OpenPlanTimetableView,
  type PlanTimetableView,
} from "@repo/contracts/lms/plan-timetable";
import {
  type OpenSessionDetailView,
  type SessionDetailResponse,
} from "@repo/contracts/lms/session-detail";

export const requireOpenPlan = (plan: PlanTimetableView | undefined): OpenPlanTimetableView => {
  if (plan?.access !== EnrollmentAccess.OPEN) {
    throw new Error(`expected an open plan, got ${plan?.access ?? "none"}`);
  }

  return plan;
};

export const requireOpenSession = (response: SessionDetailResponse): OpenSessionDetailView => {
  if (response.access !== EnrollmentAccess.OPEN) {
    throw new Error(`expected an open session, got ${response.access}`);
  }

  return response;
};
