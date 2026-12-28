import { DayOfWeek, type TrainingPlan, type Week } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import {
  createAppliedPayment,
  createAppliedPurchase,
  listCoachesOf,
  listLiveEnrollments,
  PAID_AT,
  PAID_PERIOD_END,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import {
  createTestDay,
  createTestPerformedSession,
  createTestSession,
  createTestWeek,
} from "../../test/schedule-helpers";
import { createPlanOnSale, createProductOnSale } from "../../test/storefront-fixtures";

import { deliverPurchase } from "./purchase-delivery";

const NOW = new Date(PAID_AT.getTime() + MS_PER_MINUTE);
const AFTER_EXPIRY = new Date("2027-06-02T09:00:00.000Z");
const LONGEST_PLAN_NAME = 200;

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const planOf = ({ onSale }: PurchaseStand): TrainingPlan => {
  const [plan] = onSale.plans;

  if (plan === undefined) {
    throw new Error("the product on sale has no plan");
  }

  return plan;
};

const createCopyStand = async (name?: string): Promise<PurchaseStand> => {
  const source = await createPlanOnSale(ids, name === undefined ? {} : { name });

  for (const startDate of ["2026-01-05", "2026-01-12", "2026-01-26"]) {
    const { week } = await createTestWeek(source.id, { startDate: new Date(startDate) });
    const { day } = await createTestDay(week.id, { dayOfWeek: DayOfWeek.TUESDAY });

    await createTestSession(day.id);
  }

  return createPurchaseStand(
    ids,
    await createProductOnSale(ids, { plans: [source], delivery: "COPY" }),
  );
};

const listWeeks = (planId: string): Promise<Week[]> =>
  cleanupRaw.week.findMany({ where: { planId }, orderBy: { startDate: "asc" } });

const listPlansOf = (creatorId: string): Promise<TrainingPlan[]> =>
  cleanupRaw.trainingPlan.findMany({ where: { creatorId, deletedAt: null } });

const deliverFirst = async (stand: PurchaseStand, now = NOW) => {
  const applied = await createAppliedPurchase(stand);

  await deliverPurchase(applied.purchase.id, now);

  const [enrollment] = await listLiveEnrollments(stand.buyer.id);

  if (enrollment === undefined) {
    throw new Error("the first purchase enrolled nobody");
  }

  return { ...applied, enrollment };
};

const deliverAfterExpiry = async (
  stand: PurchaseStand,
  subscriptionId: string,
): Promise<string> => {
  const periodEnd = new Date("2027-06-30T09:00:00.000Z");

  await cleanupRaw.subscription.update({
    where: { id: subscriptionId },
    data: { currentPeriodStart: AFTER_EXPIRY, currentPeriodEnd: periodEnd },
  });

  const { purchase } = await createAppliedPayment(stand, subscriptionId, {
    paidAt: AFTER_EXPIRY,
    periodStart: AFTER_EXPIRY,
    periodEnd,
  });

  await deliverPurchase(purchase.id, new Date(AFTER_EXPIRY.getTime() + MS_PER_MINUTE));

  return purchase.id;
};

describe("the delivery of a personal copy", () => {
  it("enrolls the buyer in a new plan whose weeks start on the boarding Monday", async () => {
    const stand = await createCopyStand();
    const source = planOf(stand);
    const { enrollment, subscription } = await deliverFirst(stand);

    expect(enrollment).toMatchObject({
      status: "ACTIVE",
      enrolledById: source.creatorId,
      copiedFromPlanId: source.id,
      subscriptionId: subscription.id,
      boardedAt: new Date("2027-03-10"),
    });
    expect(enrollment.planId).not.toBe(source.id);
    expect((await listWeeks(enrollment.planId)).map(({ startDate }) => startDate)).toEqual([
      new Date("2027-03-08"),
      new Date("2027-03-15"),
      new Date("2027-03-29"),
    ]);
  });

  it("starts on the Monday of its own week when it is finished days after the payment", async () => {
    const stand = await createCopyStand();
    const { enrollment } = await deliverFirst(stand, new Date("2027-03-16T09:00:00.000Z"));

    expect((await listWeeks(enrollment.planId)).map(({ startDate }) => startDate)).toEqual([
      new Date("2027-03-15"),
      new Date("2027-03-22"),
      new Date("2027-04-05"),
    ]);
  });

  it("names the copy after its source and the athlete", async () => {
    const stand = await createCopyStand();
    const { enrollment } = await deliverFirst(stand);

    expect(
      await cleanupRaw.trainingPlan.findUnique({ where: { id: enrollment.planId } }),
    ).toMatchObject({
      name: `${planOf(stand).name} · ${stand.buyer.name}`,
      status: "ACTIVE",
      creatorId: planOf(stand).creatorId,
    });
  });

  it("names the copy after its source alone when the athlete has no name", async () => {
    const stand = await createCopyStand();

    await cleanupRaw.user.update({ where: { id: stand.buyer.id }, data: { name: null } });

    const { enrollment } = await deliverFirst(stand);

    expect(
      await cleanupRaw.trainingPlan.findUnique({ where: { id: enrollment.planId } }),
    ).toMatchObject({ name: planOf(stand).name });
  });

  it("cuts a name that does not fit into a plan's 200 characters", async () => {
    const sourceName = "Strength ".repeat(22);
    const stand = await createCopyStand(sourceName);
    const { enrollment } = await deliverFirst(stand);
    const copy = await cleanupRaw.trainingPlan.findUnique({ where: { id: enrollment.planId } });

    expect(sourceName).toHaveLength(LONGEST_PLAN_NAME - 2);
    expect(copy?.name.startsWith(sourceName.trimEnd())).toBe(true);
    expect(copy?.name.length).toBeLessThanOrEqual(LONGEST_PLAN_NAME);
  });

  it("assigns the source's creator as a coach", async () => {
    const stand = await createCopyStand();

    await deliverFirst(stand);

    expect(await listCoachesOf(stand.buyer.id)).toEqual([planOf(stand).creatorId]);
  });
});

describe("a purchase after the access was over, of a product with a personal copy", () => {
  it("returns the same plan with the sessions he performed", async () => {
    const stand = await createCopyStand();
    const { enrollment, subscription } = await deliverFirst(stand);
    const session = await cleanupRaw.session.findFirstOrThrow({
      where: { day: { week: { planId: enrollment.planId } } },
    });
    const { performed } = await createTestPerformedSession(session.id, stand.buyer.id);
    const weeksBefore = await listWeeks(enrollment.planId);

    await deliverAfterExpiry(stand, subscription.id);

    expect(await listLiveEnrollments(stand.buyer.id)).toMatchObject([
      { id: enrollment.id, planId: enrollment.planId, status: "ACTIVE" },
    ]);
    expect(await listPlansOf(planOf(stand).creatorId)).toHaveLength(2);
    expect(await listWeeks(enrollment.planId)).toEqual(weeksBefore);
    expect(
      await cleanupRaw.performedSession.findUnique({ where: { id: performed.id } }),
    ).toMatchObject({ sessionId: session.id });
  });

  it("returns the same plan when the coach had removed the athlete from it", async () => {
    const stand = await createCopyStand();
    const { enrollment, subscription } = await deliverFirst(stand);

    await cleanupRaw.planEnrollment.update({
      where: { id: enrollment.id },
      data: { status: "REMOVED", deletedAt: NOW },
    });
    await deliverAfterExpiry(stand, subscription.id);

    expect(await listLiveEnrollments(stand.buyer.id)).toMatchObject([
      { planId: enrollment.planId, status: "ACTIVE", copiedFromPlanId: planOf(stand).id },
    ]);
    expect(await listPlansOf(planOf(stand).creatorId)).toHaveLength(2);
  });

  it("makes an archived copy active again", async () => {
    const stand = await createCopyStand();
    const { enrollment, subscription } = await deliverFirst(stand);

    await cleanupRaw.trainingPlan.update({
      where: { id: enrollment.planId },
      data: { status: "ARCHIVED" },
    });
    await deliverAfterExpiry(stand, subscription.id);

    expect(
      await cleanupRaw.trainingPlan.findUnique({ where: { id: enrollment.planId } }),
    ).toMatchObject({ status: "ACTIVE" });
    expect(await listPlansOf(planOf(stand).creatorId)).toHaveLength(2);
  });

  it("gives a new copy, from the new boarding Monday, when the coach deleted it", async () => {
    const stand = await createCopyStand();
    const { enrollment, subscription } = await deliverFirst(stand);

    await cleanupRaw.trainingPlan.update({
      where: { id: enrollment.planId },
      data: { deletedAt: NOW },
    });
    await cleanupRaw.planEnrollment.update({
      where: { id: enrollment.id },
      data: { status: "REMOVED", deletedAt: NOW },
    });
    await deliverAfterExpiry(stand, subscription.id);

    const [renewed] = await listLiveEnrollments(stand.buyer.id);

    expect(renewed).toMatchObject({ status: "ACTIVE", copiedFromPlanId: planOf(stand).id });
    expect(renewed?.planId).not.toBe(enrollment.planId);
    expect((await listWeeks(renewed?.planId ?? "")).map(({ startDate }) => startDate)).toEqual([
      new Date("2027-05-31"),
      new Date("2027-06-07"),
      new Date("2027-06-21"),
    ]);
  });
});

describe("an extension of a product with a personal copy", () => {
  it("leaves an archived copy archived", async () => {
    const stand = await createCopyStand();
    const { enrollment, subscription } = await deliverFirst(stand);
    const { purchase } = await createAppliedPayment(stand, subscription.id, {
      paidAt: NOW,
      periodStart: PAID_PERIOD_END,
      periodEnd: new Date("2027-05-05T11:05:00.000Z"),
    });

    await cleanupRaw.trainingPlan.update({
      where: { id: enrollment.planId },
      data: { status: "ARCHIVED" },
    });
    await deliverPurchase(purchase.id, NOW);

    expect(
      await cleanupRaw.trainingPlan.findUnique({ where: { id: enrollment.planId } }),
    ).toMatchObject({ status: "ARCHIVED" });
    expect(await listPlansOf(planOf(stand).creatorId)).toHaveLength(2);
  });
});
