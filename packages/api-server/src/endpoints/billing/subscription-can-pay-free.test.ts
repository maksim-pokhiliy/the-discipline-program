import { afterAll, describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import { MS_PER_DAY, PURCHASE_NOW } from "../../test/purchase-stand";
import { createPaidSubscription, createProductOnSale } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

describe("canPay of a row whose current price is 0", () => {
  it.each(["FREE", "MONOBANK"] as const)("is false when the row is %s", async (provider) => {
    const buyer = await createTrackedBuyer(ids);
    const onSale = await createProductOnSale(ids, { price: { amountCents: 0 } });

    await createPaidSubscription(buyer.id, onSale, {
      provider,
      autoRenew: false,
      currentPeriodStart: new Date(PURCHASE_NOW.getTime() - MS_PER_DAY),
      currentPeriodEnd: new Date(PURCHASE_NOW.getTime() + MS_PER_DAY),
    });

    const { subscriptions } = await createBillingSubscriptionApi({
      now: () => PURCHASE_NOW,
    }).list(buyer.id);

    expect(subscriptions).toMatchObject([{ canPay: false, currentPrice: { amountCents: 0 } }]);
  });
});
