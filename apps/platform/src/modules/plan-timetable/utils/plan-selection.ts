import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";
import { type PlanTimetableView } from "@repo/contracts/lms/plan-timetable";

export const resolveSelectedPlan = (
  plans: PlanTimetableView[],
  selectedPlanId: string | null,
): PlanTimetableView | undefined => {
  const pickedPlan = plans.find((plan) => plan.planId === selectedPlanId);

  if (pickedPlan !== undefined) {
    return pickedPlan;
  }

  const openPlans = plans.filter((plan) => plan.access === EnrollmentAccess.OPEN);

  return openPlans.find((plan) => plan.weeks.length > 0) ?? openPlans[0] ?? plans[0];
};
