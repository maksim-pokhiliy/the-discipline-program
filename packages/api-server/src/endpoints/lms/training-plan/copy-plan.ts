import { TRAINING_PLAN_CONSTANTS, TrainingPlanStatus } from "@repo/contracts/lms/training-plan";

import { TRAINING_PLAN_STATUS_TO_PRISMA_MAP } from "../../../mappers/lms";
import { findOrThrow, marshalNullableJson } from "../../../utils";
import {
  cloneWeekDays,
  type SourceWeek,
  type TxClient,
  WEEK_SUBTREE_INCLUDE,
  weekMondayOfUtc,
} from "../_shared";

export type CopyPlanInput = {
  sourcePlanId: string;
  name: string;
  boardedOn: Date;
};

const HALF_OF_CUT_SURROGATE_PAIR = /[\uD800-\uDBFF]$/;

const fitPlanName = (name: string): string =>
  name.slice(0, TRAINING_PLAN_CONSTANTS.MAX_NAME_LENGTH).replace(HALF_OF_CUT_SURROGATE_PAIR, "");

const copyWeeks = async (
  tx: TxClient,
  planId: string,
  weeks: SourceWeek[],
  boardedOn: Date,
): Promise<void> => {
  const [firstWeek] = weeks;

  if (firstWeek === undefined) {
    return;
  }

  const shiftMs = weekMondayOfUtc(boardedOn).getTime() - firstWeek.startDate.getTime();

  for (const week of weeks) {
    const copied = await tx.week.create({
      data: {
        planId,
        startDate: new Date(week.startDate.getTime() + shiftMs),
        notes: marshalNullableJson(week.notes),
      },
      select: { id: true },
    });

    await cloneWeekDays(tx, copied.id, week.days);
  }
};

export const copyPlanForAthlete = async (
  tx: TxClient,
  { sourcePlanId, name, boardedOn }: CopyPlanInput,
): Promise<{ planId: string }> => {
  const source = await findOrThrow(
    tx.trainingPlan.findUnique({
      where: { id: sourcePlanId },
      include: { weeks: { orderBy: { startDate: "asc" }, include: WEEK_SUBTREE_INCLUDE } },
    }),
    "Training plan",
  );

  const copy = await tx.trainingPlan.create({
    data: {
      creatorId: source.creatorId,
      name: fitPlanName(name),
      description: source.description,
      status: TRAINING_PLAN_STATUS_TO_PRISMA_MAP[TrainingPlanStatus.ACTIVE],
    },
    select: { id: true },
  });

  await copyWeeks(tx, copy.id, source.weeks, boardedOn);

  return { planId: copy.id };
};
