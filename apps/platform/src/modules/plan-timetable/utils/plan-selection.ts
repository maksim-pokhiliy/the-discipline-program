import { type PlanTimetableView } from "@repo/contracts/lms/plan-timetable";

export const resolveSelectedPlan = (
  _plans: PlanTimetableView[],
  _selectedPlanId: string | null,
): PlanTimetableView | undefined => {
  throw new Error("resolveSelectedPlan is not implemented");
};
