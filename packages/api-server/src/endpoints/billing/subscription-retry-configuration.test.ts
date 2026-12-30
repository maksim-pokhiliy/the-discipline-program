import { afterAll, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { createInGrace, OWN_TERMS } from "../../test/grace-fixtures";
import { MS_PER_HOUR } from "../../test/purchase-stand";

const BILLING_VARIABLES = [
  "BILLING_ENCRYPTION_KEY",
  "MONOBANK_API_URL",
  "MONOBANK_MERCHANT_TOKEN",
  "MONOBANK_WEBHOOK_PUBLIC_KEY",
  "SKIP_ENV_VALIDATION",
];

const ids = createBillingFixtureIds();

afterAll(async () => {
  vi.unstubAllEnvs();
  await cleanupBillingFixtures(ids);
});

describe("a subscription in the grace on a server without the billing variables", () => {
  it("is listed with its retry and is cancelled", async () => {
    const { stand, subscription } = await createInGrace(ids, {
      endsAt: new Date(Date.now() - MS_PER_HOUR),
    });

    for (const name of BILLING_VARIABLES) {
      vi.stubEnv(name, undefined);
    }

    vi.resetModules();

    const { billingSubscriptionApi } = await import("./index");

    expect(await billingSubscriptionApi.list(stand.buyer.id)).toMatchObject({
      subscriptions: [
        {
          status: "PAST_DUE",
          canRetryCharge: true,
          retriesLeft: 5,
          currentPrice: { amountCents: OWN_TERMS.amountCents },
        },
      ],
    });
    expect(await billingSubscriptionApi.cancel(stand.buyer.id, subscription.id)).toMatchObject({
      status: "EXPIRED",
      canRetryCharge: false,
      retriesLeft: 0,
    });
  });
});
