import { afterEach, describe, expect, it } from "vitest";

import { SubscriptionClosedReason } from "@repo/contracts/billing/subscription";

import {
  bindSubscription,
  buildLapsedCanceled,
  buildLapsedOneOff,
  createRiddenPlan,
  daysFromNow,
  type RiddenPlan,
} from "../../test/access-fixtures";
import { cleanup, cleanupRaw, createTestPlan } from "../../test/helpers";
import { type CleanupEntry } from "../../test/schedule-helpers";
import { lmsPlanTimetableApi } from "../lms/plan-timetable";
import { lmsSessionDetailApi } from "../lms/session-detail";

import { createBillingSubscriptionApi } from "./subscription";

const tracked: CleanupEntry[] = [];

const track = <T extends { toCleanup: CleanupEntry[] }>(fixture: T): T => {
  tracked.push(...fixture.toCleanup);

  return fixture;
};

afterEach(async () => {
  await cleanup(...tracked.splice(0));
});

const makePersonalCopy = async ({ coach, enrollmentId }: RiddenPlan): Promise<void> => {
  const template = await createTestPlan(coach.user.id, { status: "ACTIVE" });

  tracked.push({ table: "trainingPlan", id: template.id });
  await cleanupRaw.planEnrollment.update({
    where: { id: enrollmentId },
    data: { copiedFromPlanId: template.id },
  });
};

describe("the id of a closed plan", () => {
  it("is one on the timetable, on the session and in the list of subscriptions", async () => {
    const joined = track(await createRiddenPlan({ boardedAt: daysFromNow(-1) }));
    const copied = track(
      await createRiddenPlan({
        coach: joined.coach,
        riderId: joined.riderId,
        boardedAt: daysFromNow(-8),
      }),
    );

    await makePersonalCopy(copied);

    const { riderId } = joined;
    const oneOff = track(
      await bindSubscription(riderId, [joined.enrollmentId], buildLapsedOneOff()),
    );
    const canceled = track(
      await bindSubscription(riderId, [copied.enrollmentId], buildLapsedCanceled()),
    );

    const { plans } = await lmsPlanTimetableApi.getTimetable(riderId);
    const sessions = [
      await lmsSessionDetailApi.getDetail(riderId, joined.sessionId),
      await lmsSessionDetailApi.getDetail(riderId, copied.sessionId),
    ];
    const { subscriptions } = await createBillingSubscriptionApi().list(riderId);

    const behind = (planId: string) =>
      subscriptions
        .filter(({ enrolledPlanIds }) => enrolledPlanIds.includes(planId))
        .map(({ id, closedReason }) => ({ id, closedReason }));

    expect({
      onTheTimetable: plans,
      onTheSessions: sessions,
      behindTheJoined: behind(joined.planId),
      behindTheCopied: behind(copied.planId),
    }).toEqual({
      onTheTimetable: [
        { access: "CLOSED", planId: joined.planId, planTitle: joined.planTitle },
        { access: "CLOSED", planId: copied.planId, planTitle: copied.planTitle },
      ],
      onTheSessions: [
        { access: "CLOSED", planId: joined.planId, planTitle: joined.planTitle },
        { access: "CLOSED", planId: copied.planId, planTitle: copied.planTitle },
      ],
      behindTheJoined: [
        { id: oneOff.subscriptionId, closedReason: SubscriptionClosedReason.PERIOD_ENDED },
      ],
      behindTheCopied: [
        { id: canceled.subscriptionId, closedReason: SubscriptionClosedReason.CANCELED },
      ],
    });
  });
});
