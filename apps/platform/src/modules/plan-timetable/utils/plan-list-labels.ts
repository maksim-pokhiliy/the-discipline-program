import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";

import {
  PLAN_ACTIVE_SUFFIX,
  PLAN_INACTIVE_LABEL,
  PLAN_MARK_SEPARATOR,
} from "./plan-timetable.constants";

export type PlanPillLabelArgs = {
  access: EnrollmentAccess;
  planTitle: string;
};

export const planPillLabel = ({ access, planTitle }: PlanPillLabelArgs): string =>
  access === EnrollmentAccess.CLOSED
    ? `${planTitle}${PLAN_MARK_SEPARATOR}${PLAN_INACTIVE_LABEL}`
    : planTitle;

export const activePlansLabel = (plans: { access: EnrollmentAccess }[]): string => {
  const openCount = plans.filter((plan) => plan.access === EnrollmentAccess.OPEN).length;

  return `${openCount} ${PLAN_ACTIVE_SUFFIX}`;
};
