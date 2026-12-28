import { type TrainingPlan } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestProductPlan,
} from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import {
  createAppliedPurchase,
  listCoachesOf,
  listLiveEnrollments,
  PAID_AT,
  readEnrollmentIn,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { createPlanOnSale, readPurchase } from "../../test/storefront-fixtures";

import { deliverPurchase } from "./purchase-delivery";

const NOW = new Date(PAID_AT.getTime() + MS_PER_MINUTE);

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const minutesBefore = (instant: Date): Date => new Date(instant.getTime() - MS_PER_MINUTE);

const planOf = ({ onSale }: PurchaseStand): TrainingPlan => {
  const [plan] = onSale.plans;

  if (plan === undefined) {
    throw new Error("the product on sale has no plan");
  }

  return plan;
};

describe("the delivery of a plan to join", () => {
  it("enrolls the buyer in the name of the plan's creator", async () => {
    const stand = await createPurchaseStand(ids);
    const plan = planOf(stand);
    const { purchase, subscription } = await createAppliedPurchase(stand);

    await deliverPurchase(purchase.id, NOW);

    expect(await listLiveEnrollments(stand.buyer.id)).toMatchObject([
      {
        planId: plan.id,
        status: "ACTIVE",
        enrolledById: plan.creatorId,
        boardedAt: new Date("2027-03-10"),
        subscriptionId: subscription.id,
        copiedFromPlanId: null,
      },
    ]);
  });

  it("assigns the plan's creator as a coach", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase } = await createAppliedPurchase(stand);

    await deliverPurchase(purchase.id, NOW);

    expect(await listCoachesOf(stand.buyer.id)).toEqual([planOf(stand).creatorId]);
  });

  it("marks the purchase as delivered", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase } = await createAppliedPurchase(stand);

    await deliverPurchase(purchase.id, NOW);

    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "PAID",
      deliveredAt: expect.any(Date),
    });
  });

  it.each([
    ["23:30", "2027-03-10T21:30:00.000Z", "2027-03-10"],
    ["00:30", "2027-03-10T22:30:00.000Z", "2027-03-11"],
  ])("boards at %s in Kyiv by Kyiv's date", async (_time, paidAt, boardedAt) => {
    const stand = await createPurchaseStand(ids);
    const now = new Date(paidAt);
    const periodStart = minutesBefore(now);
    const { purchase } = await createAppliedPurchase(stand, {
      period: {
        paidAt: periodStart,
        periodStart,
        periodEnd: new Date("2027-04-07T21:00:00.000Z"),
      },
    });

    await deliverPurchase(purchase.id, now);

    expect(await listLiveEnrollments(stand.buyer.id)).toMatchObject([
      { boardedAt: new Date(boardedAt) },
    ]);
  });
});

describe("a delivery that is finished days after the payment", () => {
  it("boards on its own day", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase } = await createAppliedPurchase(stand);

    await deliverPurchase(purchase.id, new Date("2027-03-16T09:00:00.000Z"));

    expect(await listLiveEnrollments(stand.buyer.id)).toMatchObject([
      { boardedAt: new Date("2027-03-16") },
    ]);
  });
});

describe("the delivery of a product with a plan to join and a plan to copy", () => {
  it("gives both programs and both coaches", async () => {
    const stand = await createPurchaseStand(ids);
    const joined = planOf(stand);
    const source = await createPlanOnSale(ids);

    await createTestProductPlan(stand.onSale.product.id, source.id, { delivery: "COPY" });

    const { purchase } = await createAppliedPurchase(stand);

    await deliverPurchase(purchase.id, NOW);

    expect(await listLiveEnrollments(stand.buyer.id)).toHaveLength(2);
    expect(await readEnrollmentIn(stand.buyer.id, joined.id)).toMatchObject({
      copiedFromPlanId: null,
    });
    expect(
      await cleanupRaw.planEnrollment.count({
        where: { athleteId: stand.buyer.id, copiedFromPlanId: source.id },
      }),
    ).toBe(1);
    expect(await listCoachesOf(stand.buyer.id)).toEqual(
      [joined.creatorId, source.creatorId].sort(),
    );
  });
});
