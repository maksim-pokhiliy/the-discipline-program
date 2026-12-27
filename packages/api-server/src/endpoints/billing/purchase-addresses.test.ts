import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import { createFakePayment } from "../../test/fake-payment";
import { PURCHASE_NOW } from "../../test/purchase-stand";
import { createProductOnSale } from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

beforeAll(() => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_PLATFORM_URL", "https://platform.example.test/");
});

afterAll(async () => {
  const { prisma } = await import("../../db/client");

  await prisma.$disconnect();
  vi.unstubAllEnvs();
  await cleanupBillingFixtures(ids);
});

describe("the addresses of an invoice", () => {
  it("hold no double slash when the platform's address ends with one", async () => {
    const { createBillingPurchaseApi } = await import("./purchase");
    const payment = createFakePayment();
    const buyer = await createTrackedBuyer(ids);
    const { price } = await createProductOnSale(ids);

    await createBillingPurchaseApi({
      getPayment: () => payment.port,
      now: () => PURCHASE_NOW,
    }).start(buyer.id, { priceId: price.id, autoRenew: false });

    expect(payment.invoices[0]?.input).toMatchObject({
      redirectUrl: "https://platform.example.test/athlete/profile",
      webhookUrl: "https://platform.example.test/api/billing/monobank/webhook",
    });
  });
});
