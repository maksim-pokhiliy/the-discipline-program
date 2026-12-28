import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  TEST_API_URL,
  TEST_MERCHANT_TOKEN,
} from "../../infrastructure/payment/__fixtures__/monobank-fixtures";
import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import { listLiveEnrollments } from "../../test/payment-fixtures";
import { createProductOnSale, listPurchases } from "../../test/storefront-fixtures";
import { findTablesGrownSince, takeTableCensus } from "../../test/table-census";

const VARIABLES = [
  "BILLING_ENCRYPTION_KEY",
  "MONOBANK_API_URL",
  "MONOBANK_MERCHANT_TOKEN",
  "MONOBANK_WEBHOOK_PUBLIC_KEY",
  "SKIP_ENV_VALIDATION",
];
const TOKEN_ALONE = {
  MONOBANK_API_URL: TEST_API_URL,
  MONOBANK_MERCHANT_TOKEN: TEST_MERCHANT_TOKEN,
};
const NO_VALIDATION = { SKIP_ENV_VALIDATION: "1" };
const KEY = process.env.BILLING_ENCRYPTION_KEY ?? "";

const UNAVAILABLE = { code: "PAYMENTS_UNAVAILABLE", statusCode: 503 };

const ids = createBillingFixtureIds();

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockRejectedValue(new Error("no request may leave this test")),
  );

  for (const name of VARIABLES) {
    vi.stubEnv(name, undefined);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const importBilling = (values: Record<string, string>) => {
  for (const [name, value] of Object.entries(values)) {
    vi.stubEnv(name, value);
  }

  return import("./index");
};

const WITHOUT_THE_KEY: [name: string, values: Record<string, string>][] = [
  ["no variable at all", {}],
  ["no variable at all and no validation", NO_VALIDATION],
  ["the merchant token alone", TOKEN_ALONE],
  ["the merchant token alone and no validation", { ...TOKEN_ALONE, ...NO_VALIDATION }],
];

const INCOMPLETE: [name: string, values: Record<string, string>][] = [
  ...WITHOUT_THE_KEY,
  ["the encryption key alone", { BILLING_ENCRYPTION_KEY: KEY }],
];

const refusalOf = async (operation: Promise<unknown>): Promise<unknown> => {
  try {
    return { answered: await operation };
  } catch (error) {
    return error;
  }
};

describe("a priced purchase on a server that lacks a billing variable", () => {
  it.each(INCOMPLETE)(
    "is refused as unavailable with %s, and leaves no row",
    async (_name, values) => {
      const buyer = await createTrackedBuyer(ids);
      const { price } = await createProductOnSale(ids);
      const { billingPurchaseApi } = await importBilling(values);
      const before = await takeTableCensus();

      expect(
        await refusalOf(
          billingPurchaseApi.start(buyer.id, { priceId: price.id, autoRenew: false }),
        ),
      ).toMatchObject(UNAVAILABLE);
      expect(await findTablesGrownSince(before)).toEqual([]);
    },
  );
});

describe("the webhook of a server that lacks a billing variable", () => {
  it.each(INCOMPLETE)(
    "is refused as unavailable with %s, and leaves no row",
    async (_name, values) => {
      const { billingWebhookApi } = await importBilling(values);
      const before = await takeTableCensus();

      expect(
        await refusalOf(billingWebhookApi.receive({ rawBody: "{}", signature: "" })),
      ).toMatchObject(UNAVAILABLE);
      expect(await findTablesGrownSince(before)).toEqual([]);
    },
  );
});

describe("a free purchase on a server without the billing variables", () => {
  it.each(WITHOUT_THE_KEY)("is granted with %s", async (_name, values) => {
    const buyer = await createTrackedBuyer(ids);
    const { price, plans } = await createProductOnSale(ids, { price: { amountCents: 0 } });
    const { billingPurchaseApi } = await importBilling(values);

    expect(
      await refusalOf(billingPurchaseApi.start(buyer.id, { priceId: price.id, autoRenew: false })),
    ).toEqual({ answered: { pageUrl: null, expiresAt: null, alreadyPaid: [] } });
    expect(await listPurchases(buyer.id)).toMatchObject([{ stage: "PAID", amountCents: 0 }]);
    expect(await listLiveEnrollments(buyer.id)).toMatchObject([{ planId: plans[0]?.id }]);
  });
});
