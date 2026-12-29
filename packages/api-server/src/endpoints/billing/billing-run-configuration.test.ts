import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  TEST_API_URL,
  TEST_MERCHANT_TOKEN,
} from "../../infrastructure/payment/__fixtures__/monobank-fixtures";
import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestSubscription,
} from "../../test/billing-helpers";
import { readRow } from "../../test/billing-run-fixtures";
import { createPurchaseStand } from "../../test/purchase-stand";

const VARIABLES = [
  "BILLING_ENCRYPTION_KEY",
  "MONOBANK_API_URL",
  "MONOBANK_MERCHANT_TOKEN",
  "MONOBANK_WEBHOOK_PUBLIC_KEY",
  "SKIP_ENV_VALIDATION",
];
const KEY = process.env.BILLING_ENCRYPTION_KEY ?? "";
const LONG_OVER = new Date("2020-01-01T00:00:00.000Z");

const ids = createBillingFixtureIds();
const send = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.resetModules();
  send.mockRejectedValue(new Error("no request may leave this test"));
  vi.stubGlobal("fetch", send);

  for (const name of VARIABLES) {
    vi.stubEnv(name, undefined);
  }
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  send.mockReset();
  await cleanupBillingFixtures(ids);
});

describe("the exported run on a server that lacks a billing variable", () => {
  it.each<[string, Record<string, string>]>([
    ["no variable at all", {}],
    ["the encryption key alone", { BILLING_ENCRYPTION_KEY: KEY }],
    [
      "the merchant token alone",
      { MONOBANK_API_URL: TEST_API_URL, MONOBANK_MERCHANT_TOKEN: TEST_MERCHANT_TOKEN },
    ],
  ])("ends the periods that are over with %s, without a request", async (_name, values) => {
    const stand = await createPurchaseStand(ids);

    await createTestSubscription(stand.buyer.id, stand.onSale.product.id, {
      currentPeriodStart: LONG_OVER,
      currentPeriodEnd: LONG_OVER,
    });

    for (const [name, value] of Object.entries(values)) {
      vi.stubEnv(name, value);
    }

    const { billingRunApi } = await import("./index");

    expect(await billingRunApi.run()).toMatchObject({ isPaymentsAvailable: false, ended: 1 });
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", endedAt: LONG_OVER });
    expect(send).not.toHaveBeenCalled();
  });
});
