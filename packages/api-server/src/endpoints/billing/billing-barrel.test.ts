import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import {
  createPaidSubscription,
  createProductOnSale,
  listPurchases,
  readSubscription,
} from "../../test/storefront-fixtures";

const MS_PER_DAY = 86_400_000;

const ABSENT_VARIABLES = [
  "BILLING_ENCRYPTION_KEY",
  "MONOBANK_API_URL",
  "MONOBANK_MERCHANT_TOKEN",
  "MONOBANK_WEBHOOK_PUBLIC_KEY",
  "SKIP_ENV_VALIDATION",
];

const ids = createBillingFixtureIds();

beforeAll(() => {
  for (const name of ABSENT_VARIABLES) {
    vi.stubEnv(name, undefined);
  }
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await cleanupBillingFixtures(ids);
});

describe("the billing entry point of a server without the billing variables", () => {
  it("lists and cancels a subscription", async () => {
    const { billingSubscriptionApi } = await import("./index");
    const buyer = await createTrackedBuyer(ids);
    const onSale = await createProductOnSale(ids);
    const row = await createPaidSubscription(buyer.id, onSale, {
      autoRenew: true,
      currentPeriodStart: new Date(Date.now() - MS_PER_DAY),
      currentPeriodEnd: new Date(Date.now() + MS_PER_DAY),
    });

    expect(await billingSubscriptionApi.list(buyer.id)).toMatchObject({
      subscriptions: [{ id: row.id, status: "ACTIVE", canCancel: true }],
    });
    expect(await billingSubscriptionApi.cancel(buyer.id, row.id)).toMatchObject({
      id: row.id,
      status: "CANCELED",
      isAccessOpen: true,
    });
    expect(await readSubscription(row.id)).toMatchObject({ status: "CANCELED" });
  });

  it("refuses a purchase as unavailable and records nothing", async () => {
    const { billingPurchaseApi } = await import("./index");
    const buyer = await createTrackedBuyer(ids);
    const { price } = await createProductOnSale(ids);

    expect(
      await outcomeOf(billingPurchaseApi.start(buyer.id, { priceId: price.id, autoRenew: false })),
    ).toMatchObject({ kind: "refused", code: "PAYMENTS_UNAVAILABLE", statusCode: 503 });
    expect(await listPurchases(buyer.id)).toEqual([]);
  });
});
