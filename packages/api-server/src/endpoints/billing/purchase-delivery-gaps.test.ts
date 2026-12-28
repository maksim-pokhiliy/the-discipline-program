import { type TrainingPlan } from "@prisma/client";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import { cleanupRaw, createTestPlan, createTestUser } from "../../test/helpers";
import {
  createAppliedPurchase,
  listCoachesOf,
  listLiveEnrollments,
  PAID_AT,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import {
  createPlanOnSale,
  createProductOnSale,
  readPurchase,
} from "../../test/storefront-fixtures";

import { deliverPurchase } from "./purchase-delivery";

const NOW = new Date(PAID_AT.getTime() + MS_PER_MINUTE);
const INCOMPLETE = "billing.delivery.incomplete";

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createStandWith = async (plan: TrainingPlan, delivery: "JOIN" | "COPY" = "JOIN") =>
  createPurchaseStand(ids, await createProductOnSale(ids, { plans: [plan], delivery }));

const expectOneReport = async (
  { lines, reports, linesOf }: BillingObservers,
  { buyer }: PurchaseStand,
  told: string[],
): Promise<void> => {
  expect(reports).toHaveLength(1);
  expect(linesOf(INCOMPLETE)).toHaveLength(1);

  const everything = textOf([lines, reports]);
  const report = textOf([linesOf(INCOMPLETE), reports]);

  for (const part of told) {
    expect(report).toContain(part);
  }

  const creators = await cleanupRaw.user.findMany({ where: { id: { in: ids.planCreatorIds } } });

  for (const { name, email } of [buyer, ...creators]) {
    expect(everything).not.toContain(name);
    expect(everything).not.toContain(email);
  }
};

type Gap = [
  name: string,
  delivery: "JOIN" | "COPY",
  data: { deletedAt: Date } | { status: "ARCHIVED" },
  reason: string,
];

const PLAN_GAPS: Gap[] = [
  ["a deleted plan to join", "JOIN", { deletedAt: PAID_AT }, "PLAN_DELETED"],
  ["a deleted plan to copy", "COPY", { deletedAt: PAID_AT }, "PLAN_DELETED"],
  ["an archived plan to join", "JOIN", { status: "ARCHIVED" }, "PLAN_NOT_ACTIVE"],
];

describe("a delivery that misses a part", () => {
  it.each(PLAN_GAPS)("gives the rest without %s", async (_name, delivery, data) => {
    const missing = await createPlanOnSale(ids);
    const good = await createPlanOnSale(ids);
    const stand = await createPurchaseStand(
      ids,
      await createProductOnSale(ids, { plans: [missing, good] }),
    );
    const { purchase } = await createAppliedPurchase(stand);

    await cleanupRaw.productPlan.updateMany({ where: { planId: missing.id }, data: { delivery } });
    await cleanupRaw.trainingPlan.update({ where: { id: missing.id }, data });
    await deliverPurchase(purchase.id, NOW);

    expect(await listLiveEnrollments(stand.buyer.id)).toMatchObject([{ planId: good.id }]);
    expect(await listCoachesOf(stand.buyer.id)).toContain(good.creatorId);
    expect(await readPurchase(purchase.id)).toMatchObject({ deliveredAt: expect.any(Date) });
  });

  it.each(PLAN_GAPS)(
    "is told once with %s, by ids alone",
    async (_name, delivery, data, reason) => {
      const missing = await createPlanOnSale(ids);
      const stand = await createStandWith(missing, delivery);
      const { purchase } = await createAppliedPurchase(stand);

      await cleanupRaw.trainingPlan.update({ where: { id: missing.id }, data });

      const observers = observeBilling();

      await deliverPurchase(purchase.id, NOW);

      await expectOneReport(observers, stand, [
        purchase.id,
        stand.onSale.product.id,
        missing.id,
        reason,
      ]);
    },
  );

  it("is told once when the product's plans were unbound", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase } = await createAppliedPurchase(stand);

    await cleanupRaw.productPlan.deleteMany({ where: { productId: stand.onSale.product.id } });

    const observers = observeBilling();

    await deliverPurchase(purchase.id, NOW);

    await expectOneReport(observers, stand, [
      purchase.id,
      stand.onSale.product.id,
      "PRODUCT_WITHOUT_PLANS",
    ]);
    expect(await readPurchase(purchase.id)).toMatchObject({ deliveredAt: expect.any(Date) });
  });

  it("still copies an archived source", async () => {
    const source = await createPlanOnSale(ids);
    const stand = await createStandWith(source, "COPY");
    const { purchase } = await createAppliedPurchase(stand);

    await cleanupRaw.trainingPlan.update({
      where: { id: source.id },
      data: { status: "ARCHIVED" },
    });

    const { reports } = observeBilling();

    await deliverPurchase(purchase.id, NOW);

    expect(await listLiveEnrollments(stand.buyer.id)).toMatchObject([
      { status: "ACTIVE", copiedFromPlanId: source.id },
    ]);
    expect(reports).toEqual([]);
  });
});

describe("a delivery of a plan whose creator is no coach", () => {
  const removeProfile = (userId: string) =>
    cleanupRaw.coachProfile.deleteMany({ where: { userId } });
  const softDeleteProfile = (userId: string) =>
    cleanupRaw.coachProfile.updateMany({ where: { userId }, data: { deletedAt: PAID_AT } });

  it.each([
    ["never had a profile", removeProfile],
    ["had it deleted", softDeleteProfile],
  ])("enrolls the buyer and tells it once when he %s", async (_name, loseProfile) => {
    const plan = await createPlanOnSale(ids);
    const stand = await createStandWith(plan);
    const { purchase } = await createAppliedPurchase(stand);

    await loseProfile(plan.creatorId);

    const observers = observeBilling();

    await deliverPurchase(purchase.id, NOW);

    expect(await listLiveEnrollments(stand.buyer.id)).toMatchObject([
      { planId: plan.id, enrolledById: plan.creatorId },
    ]);
    expect(await listCoachesOf(stand.buyer.id)).toEqual([]);
    expect(await readPurchase(purchase.id)).toMatchObject({ deliveredAt: expect.any(Date) });
    await expectOneReport(observers, stand, [
      purchase.id,
      stand.onSale.product.id,
      plan.id,
      "COACH_PROFILE_MISSING",
    ]);
  });

  it("enrolls the creator who buys his own plan, without a coach and without a report", async () => {
    const buyer = await createTestUser();
    const plan = await createTestPlan(buyer.id, { status: "ACTIVE" });

    ids.buyerIds.push(buyer.id);
    ids.planIds.push(plan.id);

    const stand = { ...(await createStandWith(plan)), buyer };
    const { purchase } = await createAppliedPurchase(stand);
    const { reports, linesOf } = observeBilling();

    await deliverPurchase(purchase.id, NOW);

    expect(await listLiveEnrollments(buyer.id)).toMatchObject([{ planId: plan.id }]);
    expect(await listCoachesOf(buyer.id)).toEqual([]);
    expect(reports).toEqual([]);
    expect(linesOf(INCOMPLETE)).toEqual([]);
  });
});

describe("a delivery that fails at a write", () => {
  it.each([
    ["the copy", "lms_training_plans", "creatorId"],
    ["the enrollment", "lms_plan_enrollments", "athleteId"],
    ["the coach's assignment", "app_coach_athlete_assignments", "athleteId"],
  ] as const)(
    "of %s leaves none of it, and the next try gives all",
    async (_name, table, column) => {
      const source = await createPlanOnSale(ids);
      const stand = await createStandWith(source, "COPY");
      const { buyer, onSale } = stand;
      const { purchase, subscription } = await createAppliedPurchase(stand);
      const countPlans = () =>
        cleanupRaw.trainingPlan.count({ where: { creatorId: source.creatorId } });
      const refusal = await refuseWrites({
        table,
        column,
        value: column === "creatorId" ? source.creatorId : buyer.id,
      });

      try {
        await expect(deliverPurchase(purchase.id, NOW)).rejects.toThrow();
        expect(await refusal.countRefused()).toBeGreaterThan(0);
      } finally {
        await refusal.allow();
      }

      expect(await countPlans()).toBe(1);
      expect(await listLiveEnrollments(buyer.id)).toEqual([]);
      expect(await listCoachesOf(buyer.id)).toEqual([]);
      expect(await readPurchase(purchase.id)).toEqual(purchase);
      expect(await readSubscriptionTo(buyer.id, onSale)).toEqual(subscription);

      await deliverPurchase(purchase.id, NOW);

      expect(await countPlans()).toBe(2);
      expect(await listLiveEnrollments(buyer.id)).toHaveLength(1);
      expect(await listCoachesOf(buyer.id)).toEqual([source.creatorId]);
    },
  );
});
