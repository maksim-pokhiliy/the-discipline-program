import { EnrollmentStatus } from "@repo/contracts/lms/plan-enrollment";

import { ENROLLMENT_STATUS_TO_PRISMA_MAP } from "../../../mappers/lms";
import { findOrThrow } from "../../../utils";
import { type TxClient } from "../_shared";

export type BoardAthleteInput = {
  athleteId: string;
  planId: string;
  enrolledById: string;
  boardedOn: Date;
  copiedFromPlanId: string | null;
  isReopening: boolean;
  subscriptionId: string | null;
};

export type PersonalCopyQuery = {
  athleteId: string;
  sourcePlanId: string;
};

export const linkEnrollment = async (
  tx: TxClient,
  enrollmentId: string,
  subscriptionId: string,
): Promise<void> => {
  await tx.planEnrollment.updateMany({
    where: { id: enrollmentId, deletedAt: null },
    data: { subscriptionId },
  });
};

const renewLiveEnrollment = async (
  tx: TxClient,
  enrollmentId: string,
  { isReopening, subscriptionId }: BoardAthleteInput,
): Promise<void> => {
  if (isReopening) {
    await tx.planEnrollment.updateMany({
      where: {
        id: enrollmentId,
        status: ENROLLMENT_STATUS_TO_PRISMA_MAP[EnrollmentStatus.PAUSED],
        deletedAt: null,
      },
      data: {
        status: ENROLLMENT_STATUS_TO_PRISMA_MAP[EnrollmentStatus.ACTIVE],
        statusChangedAt: new Date(),
      },
    });
  }

  if (subscriptionId !== null) {
    await linkEnrollment(tx, enrollmentId, subscriptionId);
  }
};

export const boardAthlete = async (
  tx: TxClient,
  input: BoardAthleteInput,
): Promise<{ enrollmentId: string }> => {
  const { athleteId, planId } = input;

  const created = await tx.planEnrollment.createMany({
    data: {
      planId,
      athleteId,
      enrolledById: input.enrolledById,
      boardedAt: input.boardedOn,
      status: ENROLLMENT_STATUS_TO_PRISMA_MAP[EnrollmentStatus.ACTIVE],
      statusChangedAt: new Date(),
      subscriptionId: input.subscriptionId,
      copiedFromPlanId: input.copiedFromPlanId,
    },
    skipDuplicates: true,
  });

  const { id: enrollmentId } = await findOrThrow(
    tx.planEnrollment.findFirst({
      where: { planId, athleteId, deletedAt: null },
      select: { id: true },
    }),
    "Plan enrollment",
  );

  if (created.count === 0) {
    await renewLiveEnrollment(tx, enrollmentId, input);
  }

  return { enrollmentId };
};

export const findPersonalCopy = async (
  tx: TxClient,
  { athleteId, sourcePlanId }: PersonalCopyQuery,
): Promise<{ planId: string } | null> => {
  const copy = await tx.trainingPlan.findFirst({
    where: {
      deletedAt: null,
      enrollments: { some: { athleteId, copiedFromPlanId: sourcePlanId } },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });

  return copy === null ? null : { planId: copy.id };
};

export const reactivateCopy = async (tx: TxClient, planId: string): Promise<void> => {
  await tx.trainingPlan.updateMany({
    where: { id: planId, status: "ARCHIVED", deletedAt: null },
    data: { status: "ACTIVE" },
  });
};
