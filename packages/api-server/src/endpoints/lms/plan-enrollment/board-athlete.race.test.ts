import { afterAll, describe, expect, it } from "vitest";

import { prisma } from "../../../db/client";
import { createBarrier, holdTransaction, untilBlockedOrSettled } from "../../../test/concurrency";

import {
  createEnrollmentStand,
  enrollmentData,
  listEnrollments,
  TODAY,
} from "./__fixtures__/enrollment-stand";
import { boardAthlete, type BoardAthleteInput } from "./board-athlete";

const ENROLLMENTS_TABLE = "lms_plan_enrollments";

const stand = createEnrollmentStand();

afterAll(async () => {
  await stand.cleanup();
});

const prepare = async () => {
  const plan = await stand.createPlan();
  const athlete = await stand.createAthlete();
  const subscription = await stand.createSubscription(athlete.id);
  const input: BoardAthleteInput = {
    athleteId: athlete.id,
    planId: plan.id,
    enrolledById: plan.creatorId,
    boardedOn: TODAY,
    copiedFromPlanId: null,
    isReopening: true,
    subscriptionId: subscription.id,
  };

  return { plan, athlete, subscription, input };
};

describe("boardAthlete against another writer", () => {
  it("leaves one enrollment of two boardings at once and answers both with it", async () => {
    const { athlete, input } = await prepare();
    const meet = createBarrier(2);
    const boardTogether = (): Promise<{ enrollmentId: string }> =>
      prisma.$transaction(async (tx) => {
        await meet();

        return boardAthlete(tx, input);
      });

    const answers = await Promise.all([boardTogether(), boardTogether()]);
    const enrollments = await listEnrollments(athlete.id);

    expect(enrollments).toHaveLength(1);
    expect(answers.map(({ enrollmentId }) => enrollmentId)).toEqual([
      enrollments[0]?.id,
      enrollments[0]?.id,
    ]);
  });

  it("takes over the enrollment a coach was making at the same time", async () => {
    const { plan, athlete, subscription, input } = await prepare();
    const byCoach = await holdTransaction((tx) =>
      tx.planEnrollment.create({ data: enrollmentData(plan, athlete) }),
    );
    const boarding = prisma.$transaction((tx) => boardAthlete(tx, input));
    let met: "blocked" | "settled";

    try {
      met = await untilBlockedOrSettled(ENROLLMENTS_TABLE, boarding);
    } finally {
      await byCoach.commit();
    }

    const { enrollmentId } = await boarding;

    expect(met).toBe("blocked");
    expect(await listEnrollments(athlete.id)).toMatchObject([
      { id: enrollmentId, subscriptionId: subscription.id, deletedAt: null },
    ]);
  });
});
