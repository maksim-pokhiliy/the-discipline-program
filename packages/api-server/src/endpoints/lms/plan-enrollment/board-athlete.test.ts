import { EnrollmentStatus, type TrainingPlan, type User } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { prisma } from "../../../db/client";

import {
  BOARDED_BEFORE,
  createEnrollmentStand,
  listEnrollments,
  STATUS_SINCE,
  TODAY,
} from "./__fixtures__/enrollment-stand";
import { boardAthlete, type BoardAthleteInput } from "./board-athlete";

const stand = createEnrollmentStand();

afterAll(async () => {
  await stand.cleanup();
});

const MOMENTS: [name: string, isReopening: boolean][] = [
  ["an extension", false],
  ["a reopening", true],
];

const board = (
  plan: TrainingPlan,
  athlete: User,
  overrides: Partial<BoardAthleteInput> = {},
): Promise<{ enrollmentId: string }> =>
  prisma.$transaction((tx) =>
    boardAthlete(tx, {
      athleteId: athlete.id,
      planId: plan.id,
      enrolledById: plan.creatorId,
      boardedOn: TODAY,
      copiedFromPlanId: null,
      isReopening: true,
      subscriptionId: null,
      ...overrides,
    }),
  );

const createPair = async (): Promise<{ plan: TrainingPlan; athlete: User }> => ({
  plan: await stand.createPlan(),
  athlete: await stand.createAthlete(),
});

describe("boardAthlete without a live enrollment", () => {
  it.each(MOMENTS)("enrolls him as of the boarding day at %s", async (_name, isReopening) => {
    const { plan, athlete } = await createPair();
    const subscription = await stand.createSubscription(athlete.id);

    const { enrollmentId } = await board(plan, athlete, {
      isReopening,
      subscriptionId: subscription.id,
    });

    expect(await listEnrollments(athlete.id)).toEqual([
      expect.objectContaining({
        id: enrollmentId,
        planId: plan.id,
        status: EnrollmentStatus.ACTIVE,
        boardedAt: TODAY,
        enrolledById: plan.creatorId,
        subscriptionId: subscription.id,
        copiedFromPlanId: null,
        deletedAt: null,
      }),
    ]);
  });

  it("remembers the plan that his copy was made from", async () => {
    const { plan: copy, athlete } = await createPair();
    const source = await stand.createPlan();

    await board(copy, athlete, { copiedFromPlanId: source.id });

    expect(await listEnrollments(athlete.id)).toMatchObject([
      { planId: copy.id, copiedFromPlanId: source.id },
    ]);
  });

  it("enrolls him anew beside a removed enrollment and leaves that one alone", async () => {
    const { plan, athlete } = await createPair();
    const removed = await stand.enroll(plan, athlete, {
      status: EnrollmentStatus.REMOVED,
      deletedAt: STATUS_SINCE,
    });

    const { enrollmentId } = await board(plan, athlete);

    expect(enrollmentId).not.toBe(removed.id);
    expect(await listEnrollments(athlete.id)).toEqual([
      removed,
      expect.objectContaining({
        id: enrollmentId,
        status: EnrollmentStatus.ACTIVE,
        boardedAt: TODAY,
        deletedAt: null,
      }),
    ]);
  });
});

describe("boardAthlete over a live enrollment", () => {
  it.each([
    ["an active one at an extension", EnrollmentStatus.ACTIVE, false],
    ["an active one at a reopening", EnrollmentStatus.ACTIVE, true],
    ["a paused one at an extension", EnrollmentStatus.PAUSED, false],
  ])("keeps the status and the dates of %s", async (_name, status, isReopening) => {
    const { plan, athlete } = await createPair();
    const live = await stand.enroll(plan, athlete, { status });

    expect(await board(plan, athlete, { isReopening })).toEqual({ enrollmentId: live.id });
    expect(await listEnrollments(athlete.id)).toEqual([{ ...live, updatedAt: expect.any(Date) }]);
  });

  it("resumes a paused one at a reopening and keeps its boarding day", async () => {
    const { plan, athlete } = await createPair();
    const live = await stand.enroll(plan, athlete, { status: EnrollmentStatus.PAUSED });

    expect(await board(plan, athlete, { isReopening: true })).toEqual({ enrollmentId: live.id });

    const [resumed, ...others] = await listEnrollments(athlete.id);

    expect(others).toEqual([]);
    expect(resumed).toMatchObject({
      id: live.id,
      status: EnrollmentStatus.ACTIVE,
      boardedAt: BOARDED_BEFORE,
    });
    expect(resumed?.statusChangedAt.getTime()).toBeGreaterThan(STATUS_SINCE.getTime());
  });
});

describe("boardAthlete and the subscription of a live enrollment", () => {
  it.each(MOMENTS)(
    "links the one it is given to an unlinked one at %s",
    async (_n, isReopening) => {
      const { plan, athlete } = await createPair();
      const live = await stand.enroll(plan, athlete);
      const subscription = await stand.createSubscription(athlete.id);

      await board(plan, athlete, { isReopening, subscriptionId: subscription.id });

      expect(await listEnrollments(athlete.id)).toEqual([
        { ...live, subscriptionId: subscription.id, updatedAt: expect.any(Date) },
      ]);
    },
  );

  it("replaces another one by the one it is given", async () => {
    const { plan, athlete } = await createPair();
    const earlier = await stand.createSubscription(athlete.id);
    const given = await stand.createSubscription(athlete.id);

    await stand.enroll(plan, athlete, { subscriptionId: earlier.id });
    await board(plan, athlete, { subscriptionId: given.id });

    expect(await listEnrollments(athlete.id)).toMatchObject([{ subscriptionId: given.id }]);
  });

  it.each(MOMENTS)("leaves it alone when it is given none at %s", async (_name, isReopening) => {
    const { plan, athlete } = await createPair();
    const subscription = await stand.createSubscription(athlete.id);

    await stand.enroll(plan, athlete, { subscriptionId: subscription.id });
    await board(plan, athlete, { isReopening, subscriptionId: null });

    expect(await listEnrollments(athlete.id)).toMatchObject([{ subscriptionId: subscription.id }]);
  });
});
