import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createAppliedPurchase,
  createInvoicedPurchase,
  listLiveEnrollments,
  PAID_AT,
} from "../../test/payment-fixtures";
import { createPurchaseStand, PURCHASE_NOW, type PurchaseStand } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { createProductOnSale, listPurchases, readPurchase } from "../../test/storefront-fixtures";

import { grantFreeProduct } from "./purchase-free";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const start = ({ api, buyer, onSale }: PurchaseStand) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }));

const makeFree = async ({ onSale }: PurchaseStand): Promise<void> => {
  await cleanupRaw.price.update({ where: { id: onSale.price.id }, data: { amountCents: 0 } });
};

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

describe("a start of a product that became free after it was paid for", () => {
  it("delivers the paid purchase and answers as granted", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase } = await createAppliedPurchase(stand);

    stand.clock.set(PAID_AT);
    await makeFree(stand);

    expect(await start(stand)).toEqual({
      kind: "answered",
      answer: { pageUrl: null, expiresAt: null, alreadyPaid: [] },
    });
    expect(await readPurchase(purchase.id)).toMatchObject({ deliveredAt: expect.any(Date) });
    expect(await listLiveEnrollments(stand.buyer.id)).toHaveLength(1);
  });

  it("leaves a purchase whose payment is not recorded as it was", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase } = await createInvoicedPurchase(stand, { stage: "PAID" });

    await makeFree(stand);
    await start(stand);

    expect(await readPurchase(purchase.id)).toEqual(purchase);
  });
});

describe("a conflict in the database that a start meets", () => {
  it.each([
    ["the program of a free product", "lms_plan_enrollments", "athleteId", 0],
    ["the program of a paid page", "lms_plan_enrollments", "athleteId", 120_000],
    ["the payment of a paid page", "app_transactions", "userId", 120_000],
  ] as const)("over %s is a server error", async (_name, table, column, amountCents) => {
    const onSale = await createProductOnSale(ids, { price: { amountCents } });
    const stand = await createPurchaseStand(ids, onSale);

    if (amountCents > 0) {
      payInvoice((await createInvoicedPurchase(stand)).invoice, PAID_AT);
      stand.clock.set(PAID_AT);
    }

    const refusal = await refuseWrites({
      table,
      column,
      value: stand.buyer.id,
      errorCode: "unique_violation",
    });

    try {
      expect(await start(stand)).toMatchObject({ kind: "refused", statusCode: 500 });
      expect(await refusal.countRefused()).toBeGreaterThan(0);
    } finally {
      await refusal.allow();
    }
  });
});
