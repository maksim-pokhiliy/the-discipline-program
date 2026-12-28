import { PurchaseStage } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import {
  createPurchaseStand,
  openPage,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  createProductOnSale,
  createTestPurchase,
  listPurchases,
} from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const start = ({ api, buyer, onSale }: PurchaseStand, autoRenew: boolean) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew }));

describe("an invoice that awaited payment and is declined during its removal", () => {
  it("is not dead yet, and the next press opens a page", async () => {
    const stand = await createPurchaseStand(ids);
    const { payment, buyer } = stand;
    const { purchase } = await openPage(stand);

    payment.hooks.onRemove = async (invoice) => {
      invoice.status = "FAILED";
    };

    expect(await start(stand, true)).toMatchObject({
      kind: "refused",
      code: "BAD_GATEWAY",
      statusCode: 502,
    });
    expect(payment.countCalls("removePurchase")).toBe(1);
    expect(payment.countCalls("createPurchase")).toBe(1);
    expect(await listPurchases(buyer.id)).toEqual([purchase]);

    expect(await start(stand, true)).toMatchObject({
      kind: "answered",
      answer: { pageUrl: payment.invoices[1]?.pageUrl },
    });
    expect(await listPurchases(buyer.id)).toMatchObject([
      { id: purchase.id, stage: "CLOSED" },
      { stage: "OPEN" },
    ]);
  });
});

describe("a paid purchase and a claim in the way at once", () => {
  it("answer that the payment is being processed", async () => {
    const stand = await createPurchaseStand(ids);
    const { buyer, onSale, payment } = stand;
    const overlapping = await createProductOnSale(ids, { plans: onSale.plans });

    await createTestPurchase(buyer.id, overlapping, PURCHASE_NOW);
    await createTestPurchase(buyer.id, onSale, PURCHASE_NOW, { stage: PurchaseStage.PAID });

    expect(await start(stand, false)).toMatchObject({
      kind: "refused",
      code: "PAYMENT_PROCESSING",
    });
    expect(payment.calls).toEqual([]);
  });
});

describe("an open purchase whose invoice is missing", () => {
  it.each([
    ["the invoice id", { pageUrl: "https://pay.monobank.test/synthetic" }],
    ["the page address", { providerRef: "test-invoice-without-a-page" }],
  ])("fails loudly without %s and opens nothing", async (_name, stored) => {
    const stand = await createPurchaseStand(ids);
    const { buyer, onSale, payment } = stand;
    const open = await createTestPurchase(buyer.id, onSale, PURCHASE_NOW, {
      stage: PurchaseStage.OPEN,
      ...stored,
    });

    expect(await start(stand, false)).toMatchObject({
      kind: "refused",
      code: "INTERNAL_SERVER_ERROR",
      statusCode: 500,
    });
    expect(payment.calls).toEqual([]);
    expect(await listPurchases(buyer.id)).toEqual([open]);
  });
});
