import { type PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { clearAll } from "../../../prisma/seed/clear-all";
import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestSubscribedEnrollment,
  createTrackedPlan,
  createTrackedWebhookEvent,
} from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import { createAppliedPurchase } from "../../test/payment-fixtures";
import { createPurchaseStand } from "../../test/purchase-stand";
import { takeTableCensus } from "../../test/table-census";

const WIPE_TIMEOUT_MS = 20_000;
const ROLLBACK = new Error("roll the wipe back");

const FILLED_TABLES = [
  "app_billing_webhook_events",
  "app_product_plans",
  "app_purchases",
  "app_subscriptions",
  "app_transactions",
  "lms_plan_enrollments",
  "lms_training_plans",
  "users",
];

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createLinkedRows = async (): Promise<void> => {
  const stand = await createPurchaseStand(ids);
  const [source] = stand.onSale.plans;

  if (source === undefined) {
    throw new Error("the product on sale has no plan");
  }

  const { purchase, subscription } = await createAppliedPurchase(stand);
  const copy = await createTrackedPlan(ids, source.creatorId);
  const enrollment = await createTestSubscribedEnrollment(
    copy.id,
    stand.buyer.id,
    source.creatorId,
    subscription.id,
  );

  await cleanupRaw.planEnrollment.update({
    where: { id: enrollment.id },
    data: { copiedFromPlanId: source.id },
  });
  await createTrackedWebhookEvent(ids, { purchaseId: purchase.id });
};

describe("clearAll over linked messages and personal copies", () => {
  it("empties every table they stand in", async () => {
    const left: Record<string, number | undefined> = {};
    const filled: Record<string, number | undefined> = {};

    await createLinkedRows();
    await expect(
      cleanupRaw.$transaction(
        async (tx) => {
          const before = await takeTableCensus(tx);

          await clearAll(tx as PrismaClient);

          const after = await takeTableCensus(tx);

          for (const table of FILLED_TABLES) {
            filled[table] = before.get(table);
            left[table] = after.get(table);
          }

          throw ROLLBACK;
        },
        { timeout: WIPE_TIMEOUT_MS },
      ),
    ).rejects.toBe(ROLLBACK);

    expect(Object.values(filled)).not.toContain(0);
    expect(left).toEqual(Object.fromEntries(FILLED_TABLES.map((table) => [table, 0])));
  });
});
