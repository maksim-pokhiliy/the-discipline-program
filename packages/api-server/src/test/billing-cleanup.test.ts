import { describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestSubscribedEnrollment,
} from "./billing-helpers";
import { cleanupRaw, createTestAssignment, createTestPlan } from "./helpers";
import { createAppliedPurchase } from "./payment-fixtures";
import { createPurchaseStand } from "./purchase-stand";
import { findTablesGrownSince, takeTableCensus } from "./table-census";

describe("cleanupBillingFixtures", () => {
  it("removes what a payment made for the buyer: messages, copies and assignments", async () => {
    const before = await takeTableCensus();
    const ids = createBillingFixtureIds();
    const stand = await createPurchaseStand(ids);
    const { purchase, subscription } = await createAppliedPurchase(stand);
    const [source] = stand.onSale.plans;

    if (source === undefined) {
      throw new Error("the product on sale has no plan");
    }

    const { creatorId } = source;
    const copy = await createTestPlan(creatorId);
    const profile = await cleanupRaw.coachProfile.findUniqueOrThrow({
      where: { userId: creatorId },
    });
    const enrollment = await createTestSubscribedEnrollment(
      copy.id,
      stand.buyer.id,
      creatorId,
      subscription.id,
    );

    await cleanupRaw.planEnrollment.update({
      where: { id: enrollment.id },
      data: { copiedFromPlanId: source.id },
    });
    await createTestAssignment(profile.id, stand.buyer.id);
    await cleanupRaw.billingWebhookEvent.create({
      data: {
        provider: "MONOBANK",
        eventKey: `test-event-${crypto.randomUUID()}`,
        payload: {},
        purchaseId: purchase.id,
      },
    });

    expect(await findTablesGrownSince(before)).not.toEqual([]);

    await cleanupBillingFixtures(ids);

    expect(await findTablesGrownSince(before)).toEqual([]);
  });
});
