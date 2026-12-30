import { type PlanEnrollment, type Prisma, type TrainingPlan } from "@prisma/client";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { prisma } from "../../db/client";
import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { cleanupRaw } from "../../test/helpers";
import { lostConnection } from "../../test/lost-connection";
import { createSubscriber } from "../../test/renewal-fixtures";
import {
  createPaidSubscription,
  createPlanOnSale,
  createProductOnSale,
} from "../../test/storefront-fixtures";

import { canBuyAgain } from "./own-subscriptions";
import { createBillingSubscriptionApi } from "./subscription";

const NOW = new Date("2027-03-10T12:00:00.000Z");
const PERIOD_START = new Date("2027-02-20T08:00:00.000Z");
const PERIOD_END = new Date("2027-03-20T08:00:00.000Z");
const LONG_AGO = new Date("2027-01-05T08:00:00.000Z");
const REMOVED_AT = new Date("2027-02-01T08:00:00.000Z");
const RECENTLY = new Date("2027-02-20T08:00:00.000Z");
const SUBSCRIPTIONS_OF_THE_LONGER_LIST = 3;

const ids = createBillingFixtureIds();
const api = createBillingSubscriptionApi({ now: () => NOW });

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

type EnrollmentOverrides = Partial<
  Omit<Prisma.PlanEnrollmentUncheckedCreateInput, "planId" | "athleteId">
>;

const enroll = (
  athleteId: string,
  { id: planId, creatorId }: TrainingPlan,
  overrides: EnrollmentOverrides,
): Promise<PlanEnrollment> =>
  cleanupRaw.planEnrollment.create({
    data: {
      planId,
      athleteId,
      enrolledById: creatorId,
      boardedAt: LONG_AGO,
      createdAt: LONG_AGO,
      ...overrides,
    },
  });

const REMOVED = { status: "REMOVED", deletedAt: REMOVED_AT } as const;

const subscribe = async (athleteId: string, plans: TrainingPlan[]): Promise<string> => {
  const onSale = await createProductOnSale(ids, { plans });
  const { id } = await createPaidSubscription(athleteId, onSale, {
    currentPeriodStart: PERIOD_START,
    currentPeriodEnd: PERIOD_END,
  });

  return id;
};

const plansBehind = async (athleteId: string): Promise<Record<string, string[]>> => {
  const { subscriptions } = await api.list(athleteId);

  return Object.fromEntries(subscriptions.map(({ id, enrolledPlanIds }) => [id, enrolledPlanIds]));
};

const createPlans = async (): Promise<[kept: TrainingPlan, left: TrainingPlan]> => [
  await createPlanOnSale(ids),
  await createPlanOnSale(ids),
];

describe("the plans behind a subscription in my list", () => {
  it("are those of his active and his paused enrollments, in the order of their ids", async () => {
    const buyer = await createTrackedBuyer(ids);
    const plans = [...(await createPlans()), await createPlanOnSale(ids)];
    const subscriptionId = await subscribe(buyer.id, plans);
    const planIds = plans.map(({ id }) => id).sort();

    for (const [index, planId] of [...planIds].reverse().entries()) {
      const plan = plans.find(({ id }) => id === planId);

      if (plan === undefined) {
        throw new Error("the plan is not one of the three");
      }

      await enroll(buyer.id, plan, {
        subscriptionId,
        status: index === 1 ? "PAUSED" : "ACTIVE",
        createdAt: new Date(LONG_AGO.getTime() + index),
      });
    }

    expect(await plansBehind(buyer.id)).toEqual({ [subscriptionId]: planIds });
  });

  it("hold his personal copy and not the plan it was made from", async () => {
    const { stand, subscription, enrollments } = await createSubscriber(ids, {
      form: "running",
      onSale: { delivery: "COPY" },
    });
    const [copy] = enrollments;

    expect(copy?.copiedFromPlanId).toBe(stand.onSale.plans[0]?.id);
    expect(await plansBehind(stand.buyer.id)).toEqual({ [subscription.id]: [copy?.planId] });
  });

  it("stand under the one of two subscriptions that his enrollment hangs on", async () => {
    const buyer = await createTrackedBuyer(ids);
    const plan = await createPlanOnSale(ids);
    const linked = await subscribe(buyer.id, [plan]);
    const other = await subscribe(buyer.id, [plan]);

    await enroll(buyer.id, plan, { subscriptionId: linked });

    expect(await plansBehind(buyer.id)).toEqual({ [linked]: [plan.id], [other]: [] });
  });

  it("hold no plan of another athlete, whatever his enrollment points at", async () => {
    const buyer = await createTrackedBuyer(ids);
    const stranger = await createTrackedBuyer(ids);
    const [own, foreign] = await createPlans();
    const subscriptionId = await subscribe(buyer.id, [own, foreign]);
    const strangers = await subscribe(stranger.id, [own]);

    await enroll(buyer.id, own, { subscriptionId });
    await enroll(stranger.id, foreign, { subscriptionId });
    await enroll(stranger.id, own, { subscriptionId: strangers });

    expect({
      his: await plansBehind(buyer.id),
      theOthers: await plansBehind(stranger.id),
    }).toEqual({
      his: { [subscriptionId]: [own.id] },
      theOthers: { [strangers]: [own.id] },
    });
  });
});

describe("the plans behind a subscription in my list, without a removed enrollment", () => {
  it("leave it out when nothing came after it", async () => {
    const buyer = await createTrackedBuyer(ids);
    const [kept, left] = await createPlans();
    const subscriptionId = await subscribe(buyer.id, [kept, left]);

    await enroll(buyer.id, kept, { subscriptionId });
    await enroll(buyer.id, left, { subscriptionId, ...REMOVED });

    expect(await plansBehind(buyer.id)).toEqual({ [subscriptionId]: [kept.id] });
  });

  it("name the plan under the subscription that his new enrollment hangs on", async () => {
    const buyer = await createTrackedBuyer(ids);
    const [kept, again] = await createPlans();
    const former = await subscribe(buyer.id, [kept, again]);
    const current = await subscribe(buyer.id, [again]);

    await enroll(buyer.id, kept, { subscriptionId: former });
    await enroll(buyer.id, again, { subscriptionId: former, ...REMOVED });
    await enroll(buyer.id, again, { subscriptionId: current, createdAt: RECENTLY });

    expect(await plansBehind(buyer.id)).toEqual({ [former]: [kept.id], [current]: [again.id] });
  });

  it("name the plan nowhere when the coach added him again without a subscription", async () => {
    const buyer = await createTrackedBuyer(ids);
    const [kept, again] = await createPlans();
    const subscriptionId = await subscribe(buyer.id, [kept, again]);

    await enroll(buyer.id, kept, { subscriptionId });
    await enroll(buyer.id, again, { subscriptionId, ...REMOVED });
    await enroll(buyer.id, again, { createdAt: RECENTLY });

    expect(await plansBehind(buyer.id)).toEqual({ [subscriptionId]: [kept.id] });
  });

  it("leave out a deleted plan", async () => {
    const buyer = await createTrackedBuyer(ids);
    const [kept, deleted] = await createPlans();
    const subscriptionId = await subscribe(buyer.id, [kept, deleted]);

    await enroll(buyer.id, kept, { subscriptionId });
    await enroll(buyer.id, deleted, { subscriptionId, ...REMOVED });
    await cleanupRaw.trainingPlan.update({
      where: { id: deleted.id },
      data: { deletedAt: REMOVED_AT },
    });

    expect(await plansBehind(buyer.id)).toEqual({ [subscriptionId]: [kept.id] });
  });
});

const spyOnEnrollmentReads = (): (() => number) => {
  const reads = [
    vi.spyOn(prisma.planEnrollment, "findMany"),
    vi.spyOn(prisma.planEnrollment, "findFirst"),
    vi.spyOn(prisma.planEnrollment, "findFirstOrThrow"),
    vi.spyOn(prisma.planEnrollment, "findUnique"),
    vi.spyOn(prisma.planEnrollment, "findUniqueOrThrow"),
  ];

  return () => reads.reduce((count, read) => count + read.mock.calls.length, 0);
};

describe("the reads behind the plans of a subscription", () => {
  it.each([1, SUBSCRIPTIONS_OF_THE_LONGER_LIST])(
    "are one read of enrollments for a list of %i",
    async (size) => {
      const buyer = await createTrackedBuyer(ids);
      const expected: Record<string, string[]> = {};

      for (let index = 0; index < size; index++) {
        const plan = await createPlanOnSale(ids);
        const subscriptionId = await subscribe(buyer.id, [plan]);

        await enroll(buyer.id, plan, { subscriptionId });
        expected[subscriptionId] = [plan.id];
      }

      const countReads = spyOnEnrollmentReads();
      const listed = await plansBehind(buyer.id);

      expect({ listed, reads: countReads() }).toEqual({ listed: expected, reads: 1 });
    },
  );

  it("are none when an email asks whether he can buy again", async () => {
    const buyer = await createTrackedBuyer(ids);
    const plan = await createPlanOnSale(ids);
    const subscriptionId = await subscribe(buyer.id, [plan]);

    await enroll(buyer.id, plan, { subscriptionId });

    const countReads = spyOnEnrollmentReads();
    const subscriptions = vi.spyOn(prisma.subscription, "findMany");

    await canBuyAgain(prisma, buyer.id, subscriptionId, NOW);

    expect(countReads()).toBe(0);
    expect(subscriptions).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(subscriptions.mock.calls)).not.toContain("enrollments");
  });

  it("refuse the list with our own error when the database is lost", async () => {
    const buyer = await createTrackedBuyer(ids);
    const plan = await createPlanOnSale(ids);

    await enroll(buyer.id, plan, { subscriptionId: await subscribe(buyer.id, [plan]) });
    vi.spyOn(prisma.planEnrollment, "findMany").mockRejectedValue(lostConnection());

    expect(await outcomeOf(api.list(buyer.id))).toMatchObject({
      kind: "refused",
      statusCode: 500,
      message: expect.stringContaining("Database operation failed"),
    });
  });
});
