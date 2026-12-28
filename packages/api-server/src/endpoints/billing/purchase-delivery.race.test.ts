import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import {
  createAppliedPurchase,
  listCoachesOf,
  listLiveEnrollments,
  PAID_AT,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE } from "../../test/purchase-stand";
import { createPlanOnSale, createProductOnSale } from "../../test/storefront-fixtures";

import { deliverPurchase } from "./purchase-delivery";

const NOW = new Date(PAID_AT.getTime() + MS_PER_MINUTE);
const PARALLEL_DELIVERIES = 10;

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const deliverTwice = async (purchaseId: string): Promise<void> => {
  await deliverPurchase(purchaseId, NOW);
  await deliverPurchase(purchaseId, NOW);
};

const deliverTenAtOnce = async (purchaseId: string): Promise<void> => {
  await Promise.all(
    Array.from({ length: PARALLEL_DELIVERIES }, () => deliverPurchase(purchaseId, NOW)),
  );
};

describe("a purchase delivered more than once", () => {
  it.each([
    ["one after the other", deliverTwice],
    ["ten times at once", deliverTenAtOnce],
  ])("%s gives one copy, one enrollment and one coach", async (_name, deliver) => {
    const source = await createPlanOnSale(ids);
    const stand = await createPurchaseStand(
      ids,
      await createProductOnSale(ids, { plans: [source], delivery: "COPY" }),
    );
    const { purchase } = await createAppliedPurchase(stand);

    await deliver(purchase.id);

    expect(await listLiveEnrollments(stand.buyer.id)).toHaveLength(1);
    expect(await listCoachesOf(stand.buyer.id)).toEqual([source.creatorId]);
    expect(await cleanupRaw.trainingPlan.count({ where: { creatorId: source.creatorId } })).toBe(2);
  });

  it("does not bring back an enrollment that the coach removed since", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase } = await createAppliedPurchase(stand);

    await deliverPurchase(purchase.id, NOW);

    const [enrollment] = await listLiveEnrollments(stand.buyer.id);

    await cleanupRaw.planEnrollment.updateMany({
      where: { id: enrollment?.id ?? "" },
      data: { status: "REMOVED", deletedAt: NOW },
    });
    await deliverPurchase(purchase.id, NOW);

    expect(enrollment).toBeDefined();
    expect(await listLiveEnrollments(stand.buyer.id)).toEqual([]);
  });
});

describe("two athletes who bought the same plan", () => {
  it("both get in when they are delivered at once", async () => {
    const first = await createPurchaseStand(ids);
    const second = await createPurchaseStand(ids, first.onSale);
    const purchases = [await createAppliedPurchase(first), await createAppliedPurchase(second)];

    await Promise.all(purchases.map(({ purchase }) => deliverPurchase(purchase.id, NOW)));

    const [plan] = first.onSale.plans;

    for (const { buyer } of [first, second]) {
      expect(await listLiveEnrollments(buyer.id)).toMatchObject([
        { planId: plan?.id, status: "ACTIVE" },
      ]);
      expect(await listCoachesOf(buyer.id)).toEqual([plan?.creatorId]);
    }
  });
});
