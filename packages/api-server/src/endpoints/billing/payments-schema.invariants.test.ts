import { afterAll, describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTrackedBuyer,
  createTrackedWebhookEvent,
} from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import { createTestEnrollment } from "../../test/schedule-helpers";
import {
  createPlanOnSale,
  createProductOnSale,
  createTestPurchase,
} from "../../test/storefront-fixtures";

const STARTED_AT = new Date("2027-03-10T12:00:00.000Z");

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

describe("the foreign keys the payments added", () => {
  it("keep a webhook event without its purchase when the purchase is deleted", async () => {
    const buyer = await createTrackedBuyer(ids);
    const purchase = await createTestPurchase(buyer.id, await createProductOnSale(ids), STARTED_AT);
    const event = await createTrackedWebhookEvent(ids, { purchaseId: purchase.id });

    await cleanupRaw.purchase.delete({ where: { id: purchase.id } });

    expect(
      await cleanupRaw.billingWebhookEvent.findUniqueOrThrow({ where: { id: event.id } }),
    ).toEqual({ ...event, purchaseId: null });
  });

  it("keep the enrollment in a copy without its source when the source is deleted", async () => {
    const athlete = await createTrackedBuyer(ids);
    const source = await createPlanOnSale(ids);
    const copy = await createPlanOnSale(ids);
    const { enrollment } = await createTestEnrollment(copy.id, athlete.id, copy.creatorId);

    await cleanupRaw.planEnrollment.update({
      where: { id: enrollment.id },
      data: { copiedFromPlanId: source.id },
    });
    await cleanupRaw.trainingPlan.delete({ where: { id: source.id } });

    expect(
      await cleanupRaw.planEnrollment.findUniqueOrThrow({ where: { id: enrollment.id } }),
    ).toMatchObject({ planId: copy.id, copiedFromPlanId: null, deletedAt: null });
  });
});
