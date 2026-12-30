import { afterEach, describe, expect, it } from "vitest";

import { bindSubscription, buildExpired, createRiddenPlan } from "../../../test/access-fixtures";
import { cleanup, cleanupRaw, createTestPlan } from "../../../test/helpers";
import { type CleanupEntry } from "../../../test/schedule-helpers";

import { lmsSessionDetailApi } from "./session-detail";

const tracked: CleanupEntry[] = [];

afterEach(async () => {
  await cleanup(...tracked.splice(0));
});

describe("the plan of a closed session", () => {
  it("is his personal copy and not the plan it was made from", async () => {
    const copy = await createRiddenPlan();

    tracked.push(...copy.toCleanup);

    const template = await createTestPlan(copy.coach.user.id, { status: "ACTIVE" });

    tracked.push({ table: "trainingPlan", id: template.id });
    await cleanupRaw.planEnrollment.update({
      where: { id: copy.enrollmentId },
      data: { copiedFromPlanId: template.id },
    });

    const bound = await bindSubscription(copy.riderId, [copy.enrollmentId], buildExpired());

    tracked.push(...bound.toCleanup);

    expect(await lmsSessionDetailApi.getDetail(copy.riderId, copy.sessionId)).toStrictEqual({
      access: "CLOSED",
      planId: copy.planId,
      planTitle: copy.planTitle,
    });
  });
});
