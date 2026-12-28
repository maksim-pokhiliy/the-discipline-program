import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { createPurchaseStand, PURCHASE_NOW } from "../../test/purchase-stand";
import { listPurchases } from "../../test/storefront-fixtures";

import { grantFreeProduct } from "./purchase-free";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

describe("a free grant of a price that got an amount meanwhile", () => {
  it("gives nothing and asks for another try", async () => {
    const { buyer, onSale } = await createPurchaseStand(ids);
    const request = { priceId: onSale.price.id, autoRenew: false };

    expect(await outcomeOf(grantFreeProduct(buyer.id, request, PURCHASE_NOW))).toMatchObject({
      kind: "refused",
      code: "PURCHASE_IN_PROGRESS",
    });
    expect(await listPurchases(buyer.id)).toEqual([]);
  });
});
