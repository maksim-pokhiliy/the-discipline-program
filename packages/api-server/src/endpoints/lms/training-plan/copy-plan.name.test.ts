import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { TRAINING_PLAN_CONSTANTS } from "@repo/contracts/lms/training-plan";

import { prisma } from "../../../db/client";
import { cleanupRaw, createTestPlan, createTestUser } from "../../../test/helpers";

import { copyPlanForAthlete } from "./copy-plan";

const BOARDED_ON = new Date("2027-06-09T00:00:00.000Z");
const FITTING = "n".repeat(TRAINING_PLAN_CONSTANTS.MAX_NAME_LENGTH - 1);

describe("copyPlanForAthlete and a name whose cut falls inside an emoji", () => {
  let creatorId: string;

  beforeAll(async () => {
    creatorId = (await createTestUser()).id;
  });

  afterAll(async () => {
    await cleanupRaw.trainingPlan.deleteMany({ where: { creatorId } });
    await cleanupRaw.user.delete({ where: { id: creatorId } });
  });

  it("drops the emoji whole", async () => {
    const source = await createTestPlan(creatorId, { status: "ACTIVE" });

    const { planId } = await prisma.$transaction((tx) =>
      copyPlanForAthlete(tx, {
        sourcePlanId: source.id,
        name: `${FITTING}\u{1F4AA} and the rest`,
        boardedOn: BOARDED_ON,
      }),
    );

    expect(
      await cleanupRaw.trainingPlan.findUniqueOrThrow({ where: { id: planId } }),
    ).toMatchObject({ name: FITTING });
  });
});
