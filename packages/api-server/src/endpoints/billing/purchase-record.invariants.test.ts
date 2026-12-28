import { type PrismaClient, PurchaseStage } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { clearAll } from "../../../prisma/seed/clear-all";
import {
  type BillingFixtureIds,
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import {
  createProductOnSale,
  createTestPurchase,
  listPurchases,
} from "../../test/storefront-fixtures";

const STARTED_AT = new Date("2027-03-10T12:00:00.000Z");
const UNIQUE_VIOLATION = { code: "P2002" };
const FOREIGN_KEY_VIOLATION = { code: "P2003" };
const ROLLBACK = new Error("roll the wipe back");
const WIPE_TIMEOUT_MS = 20_000;

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const startOne = async (fixtureIds: BillingFixtureIds = ids) => {
  const buyer = await createTrackedBuyer(fixtureIds);
  const onSale = await createProductOnSale(fixtureIds);
  const purchase = await createTestPurchase(buyer.id, onSale, STARTED_AT);

  return { buyer, onSale, purchase };
};

describe("app_purchases_providerRef_key", () => {
  it("refuses a second purchase with the same invoice id", async () => {
    const { buyer, onSale } = await startOne();
    const providerRef = `test-invoice-${crypto.randomUUID()}`;
    const open = { stage: PurchaseStage.OPEN, providerRef };

    await createTestPurchase(buyer.id, onSale, STARTED_AT, open);

    await expect(createTestPurchase(buyer.id, onSale, STARTED_AT, open)).rejects.toMatchObject(
      UNIQUE_VIOLATION,
    );
  });

  it("accepts any number of purchases without an invoice id", async () => {
    const { buyer, onSale } = await startOne();

    await createTestPurchase(buyer.id, onSale, STARTED_AT, { providerRef: null });

    expect(await listPurchases(buyer.id)).toHaveLength(2);
  });
});

describe("the foreign keys of app_purchases", () => {
  it("refuse a hard delete of the buyer", async () => {
    const { buyer } = await startOne();

    await expect(cleanupRaw.user.delete({ where: { id: buyer.id } })).rejects.toMatchObject(
      FOREIGN_KEY_VIOLATION,
    );
  });

  it("refuse a hard delete of the product", async () => {
    const { onSale } = await startOne();

    await expect(
      cleanupRaw.product.delete({ where: { id: onSale.product.id } }),
    ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
  });

  it("refuse a hard delete of the price", async () => {
    const { onSale } = await startOne();

    await expect(cleanupRaw.price.delete({ where: { id: onSale.price.id } })).rejects.toMatchObject(
      FOREIGN_KEY_VIOLATION,
    );
  });
});

describe("the cleanups that meet a purchase", () => {
  it("cleanupBillingFixtures removes it with its buyer, product and price", async () => {
    const ownIds = createBillingFixtureIds();
    const { buyer, onSale, purchase } = await startOne(ownIds);

    await cleanupBillingFixtures(ownIds);

    expect({
      purchases: await cleanupRaw.purchase.count({ where: { id: purchase.id } }),
      buyers: await cleanupRaw.user.count({ where: { id: buyer.id } }),
      products: await cleanupRaw.product.count({ where: { id: onSale.product.id } }),
      prices: await cleanupRaw.price.count({ where: { id: onSale.price.id } }),
    }).toEqual({ purchases: 0, buyers: 0, products: 0, prices: 0 });
  });

  it("clearAll empties the table and the tables it refers to", async () => {
    const { purchase } = await startOne();
    const left: Record<string, number> = {};

    await expect(
      cleanupRaw.$transaction(
        async (tx) => {
          await clearAll(tx as PrismaClient);

          left.purchases = await tx.purchase.count();
          left.users = await tx.user.count();
          left.products = await tx.product.count();
          left.prices = await tx.price.count();

          throw ROLLBACK;
        },
        { timeout: WIPE_TIMEOUT_MS },
      ),
    ).rejects.toBe(ROLLBACK);

    expect(left).toEqual({ purchases: 0, users: 0, products: 0, prices: 0 });
    expect(await cleanupRaw.purchase.count({ where: { id: purchase.id } })).toBe(1);
  });
});
