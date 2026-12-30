import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import { createPaidSubscription, createProductOnSale } from "../../test/storefront-fixtures";

const MS_PER_DAY = 86_400_000;

const ids = createBillingFixtureIds();

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("SKIP_ENV_VALIDATION", undefined);
  vi.stubEnv("RESEND_API_KEY", "synthetic-api-key");
  vi.stubEnv("EMAIL_FROM", "not-an-address");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await cleanupBillingFixtures(ids);
});

describe("the billing entry point of a server with a malformed EMAIL_FROM", () => {
  it("loads, lists and cancels", async () => {
    const { billingSubscriptionApi } = await import("./index");
    const buyer = await createTrackedBuyer(ids);
    const { id } = await createPaidSubscription(buyer.id, await createProductOnSale(ids), {
      autoRenew: true,
      currentPeriodStart: new Date(Date.now() - MS_PER_DAY),
      currentPeriodEnd: new Date(Date.now() + MS_PER_DAY),
    });

    expect(await billingSubscriptionApi.list(buyer.id)).toMatchObject({
      subscriptions: [{ id, status: "ACTIVE" }],
    });
    expect(await billingSubscriptionApi.cancel(buyer.id, id)).toMatchObject({
      id,
      status: "CANCELED",
    });
  });
});
