import { type PlanEnrollment, type Prisma, type Subscription } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import {
  createAppliedPurchase,
  listLiveEnrollments,
  PAID_AT,
  PAID_PERIOD_END,
  readEnrollmentIn,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_MINUTE,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { createPaidSubscription, createProductOnSale } from "../../test/storefront-fixtures";

import { deliverPurchase } from "./purchase-delivery";

const NOW = new Date(PAID_AT.getTime() + MS_PER_MINUTE);
const BOARDED_AT = new Date("2027-02-01");
const NEXT_PERIOD_END = new Date(PAID_PERIOD_END.getTime() + 28 * MS_PER_DAY);

const REOPENING = {
  paidAt: PAID_AT,
  periodStart: PAID_AT,
  periodEnd: PAID_PERIOD_END,
};
const EXTENSION = {
  paidAt: PAID_AT,
  periodStart: PAID_PERIOD_END,
  periodEnd: NEXT_PERIOD_END,
};

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const firstPlanOf = ({ onSale }: PurchaseStand) => {
  const [plan] = onSale.plans;

  if (plan === undefined) {
    throw new Error("the product on sale has no plan");
  }

  return plan;
};

const enroll = (
  stand: PurchaseStand,
  overrides: Partial<Prisma.PlanEnrollmentUncheckedCreateInput>,
): Promise<PlanEnrollment> => {
  const { id: planId, creatorId: enrolledById } = firstPlanOf(stand);

  return cleanupRaw.planEnrollment.create({
    data: {
      planId,
      enrolledById,
      athleteId: stand.buyer.id,
      boardedAt: BOARDED_AT,
      ...overrides,
    },
  });
};

const readEnrollment = (stand: PurchaseStand) =>
  readEnrollmentIn(stand.buyer.id, firstPlanOf(stand).id);

type Cover = { days: number; autoRenew: boolean };

type OverlapCase = [name: string, first: Cover, second: Cover, winner: "first" | "second"];

const OVERLAPS: OverlapCase[] = [
  [
    "moves to the bought one that ends later",
    { days: 10, autoRenew: false },
    { days: 28, autoRenew: false },
    "second",
  ],
  [
    "stays with the earlier one that ends later",
    { days: 40, autoRenew: false },
    { days: 28, autoRenew: false },
    "first",
  ],
  [
    "stays with the earlier one that renews, whatever its date",
    { days: 10, autoRenew: true },
    { days: 28, autoRenew: false },
    "first",
  ],
  [
    "moves to the bought one that renews, whatever its date",
    { days: 40, autoRenew: false },
    { days: 28, autoRenew: true },
    "second",
  ],
  [
    "stays where it is when both end at once",
    { days: 28, autoRenew: false },
    { days: 28, autoRenew: false },
    "first",
  ],
  [
    "stays where it is when both renew, whatever their dates",
    { days: 10, autoRenew: true },
    { days: 28, autoRenew: true },
    "first",
  ],
];

const daysAfterPayment = (days: number): Date => new Date(PAID_AT.getTime() + days * MS_PER_DAY);

describe("an enrollment that two subscriptions cover", () => {
  it.each(OVERLAPS)("%s", async (_name, first, second, winner) => {
    const stand = await createPurchaseStand(ids);
    const { buyer, onSale } = stand;
    const earlier = await createPaidSubscription(buyer.id, onSale, {
      autoRenew: first.autoRenew,
      currentPeriodStart: BOARDED_AT,
      currentPeriodEnd: daysAfterPayment(first.days),
    });

    await enroll(stand, { subscriptionId: earlier.id });

    const { purchase, subscription } = await createAppliedPurchase(
      { ...stand, onSale: await createProductOnSale(ids, { plans: onSale.plans }) },
      {
        period: { ...REOPENING, periodEnd: daysAfterPayment(second.days) },
        purchase: { autoRenew: second.autoRenew },
      },
    );
    const rows: Record<OverlapCase[3], Subscription> = { first: earlier, second: subscription };

    await deliverPurchase(purchase.id, NOW);

    expect(await listLiveEnrollments(buyer.id)).toHaveLength(1);
    expect(await readEnrollment(stand)).toMatchObject({ subscriptionId: rows[winner].id });
  });
});

describe("an enrollment that the coach paused", () => {
  it.each([
    ["stays paused by an extension", EXTENSION, "PAUSED"],
    ["resumes by a purchase after the access was closed", REOPENING, "ACTIVE"],
  ] as const)("%s", async (_name, period, status) => {
    const stand = await createPurchaseStand(ids);
    const { purchase, subscription } = await createAppliedPurchase(stand, { period });
    const paused = await enroll(stand, { status: "PAUSED", subscriptionId: subscription.id });

    await deliverPurchase(purchase.id, NOW);

    expect(await readEnrollment(stand)).toMatchObject({
      id: paused.id,
      status,
      boardedAt: BOARDED_AT,
    });
  });
});

describe("an enrollment that the coach made by hand", () => {
  it.each([
    ["stays without a subscription by an extension", EXTENSION, false],
    ["follows the payment that opens the access", REOPENING, true],
  ] as const)("%s", async (_name, period, isLinked) => {
    const stand = await createPurchaseStand(ids);
    const byHand = await enroll(stand, {});
    const { purchase, subscription } = await createAppliedPurchase(stand, { period });

    await deliverPurchase(purchase.id, NOW);

    expect(await readEnrollment(stand)).toMatchObject({
      id: byHand.id,
      subscriptionId: isLinked ? subscription.id : null,
    });
  });
});

describe("an enrollment that the coach removed", () => {
  it("is made again by a new purchase", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase, subscription } = await createAppliedPurchase(stand);
    const removed = await enroll(stand, {
      status: "REMOVED",
      deletedAt: BOARDED_AT,
      subscriptionId: subscription.id,
    });

    await deliverPurchase(purchase.id, NOW);

    const [enrollment] = await listLiveEnrollments(stand.buyer.id);

    expect(enrollment).toMatchObject({
      status: "ACTIVE",
      boardedAt: new Date("2027-03-10"),
      subscriptionId: subscription.id,
    });
    expect(enrollment?.id).not.toBe(removed.id);
  });
});
