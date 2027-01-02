import { type PrismaClient, PurchaseOrderStage } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { clearAll } from "../../../prisma/seed/clear-all";
import { createBillingFixtureIds, createTrackedWebhookEvent } from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import { cleanupOrderFixtures, newEmail, readOrder } from "../../test/order-fixtures";
import { createCrowdOfOrders, orderDataOf } from "../../test/order-flows";
import { createPurchaseStand, PURCHASE_NOW, type PurchaseStand } from "../../test/purchase-stand";
import { createTestPurchase } from "../../test/storefront-fixtures";

const WIPE_TIMEOUT_MS = 20_000;
const ROLLBACK = new Error("roll the wipe back");

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupOrderFixtures(ids);
});

type Unique = { secretHash?: string | null; providerRef?: string | null };

const createRow = (stand: PurchaseStand, data: Unique = {}) =>
  cleanupRaw.purchaseOrder.create({ data: { ...orderDataOf(stand), email: newEmail(), ...data } });

describe("two orders", () => {
  it.each(["secretHash", "providerRef"] as const)("cannot share one %s", async (field) => {
    const stand = await createPurchaseStand(ids);
    const value = `test-${crypto.randomUUID()}`;

    await createRow(stand, { [field]: value });

    await expect(createRow(stand, { [field]: value })).rejects.toMatchObject({ code: "P2002" });
  });

  it("can both be without a secret and without an invoice", async () => {
    const stand = await createPurchaseStand(ids);

    await createRow(stand, { secretHash: null, providerRef: null });

    await expect(createRow(stand, { secretHash: null, providerRef: null })).resolves.toMatchObject({
      secretHash: null,
      providerRef: null,
    });
  });
});

describe("the rows an order stands between", () => {
  it("keep a price and a product from being deleted while an order names them", async () => {
    const stand = await createPurchaseStand(ids);
    const { price, product } = stand.onSale;

    await createRow(stand);

    await expect(cleanupRaw.price.delete({ where: { id: price.id } })).rejects.toMatchObject({
      code: "P2003",
    });
    await expect(cleanupRaw.product.delete({ where: { id: product.id } })).rejects.toMatchObject({
      code: "P2003",
    });
  });

  it("leave the order without its purchase when the purchase is deleted", async () => {
    const stand = await createPurchaseStand(ids);
    const purchase = await createTestPurchase(stand.buyer.id, stand.onSale, PURCHASE_NOW);
    const { id } = await createRow(stand);
    const linked = await cleanupRaw.purchaseOrder.update({
      where: { id },
      data: { purchaseId: purchase.id },
    });

    await cleanupRaw.purchase.delete({ where: { id: purchase.id } });

    expect(await readOrder(id)).toEqual({ ...linked, purchaseId: null });
  });

  it("leave a message without its order when the order is deleted", async () => {
    const stand = await createPurchaseStand(ids);
    const { id: orderId } = await createRow(stand);
    const event = await createTrackedWebhookEvent(ids, { orderId });

    await cleanupRaw.purchaseOrder.delete({ where: { id: orderId } });

    expect(
      await cleanupRaw.billingWebhookEvent.findUniqueOrThrow({ where: { id: event.id } }),
    ).toEqual({ ...event, orderId: null });
  });
});

describe("clearAll over orders", () => {
  it("empties the table of orders of every stage", async () => {
    const stand = await createPurchaseStand(ids);
    const stages = Object.values(PurchaseOrderStage);
    const orders = await createCrowdOfOrders(
      stand,
      stages.map(() => PURCHASE_NOW),
    );
    const purchase = await createTestPurchase(stand.buyer.id, stand.onSale, PURCHASE_NOW);
    let counts: number[] = [];

    for (const [place, stage] of stages.entries()) {
      await cleanupRaw.purchaseOrder.update({
        where: { id: orders[place]?.id ?? "" },
        data: { stage, purchaseId: stage === "PAID" ? purchase.id : null },
      });
    }

    await expect(
      cleanupRaw.$transaction(
        async (tx) => {
          const before = await tx.purchaseOrder.count();

          await clearAll(tx as PrismaClient);
          counts = [before, await tx.purchaseOrder.count(), await tx.price.count()];

          throw ROLLBACK;
        },
        { timeout: WIPE_TIMEOUT_MS },
      ),
    ).rejects.toBe(ROLLBACK);

    expect(counts[0]).toBeGreaterThanOrEqual(stages.length);
    expect(counts.slice(1)).toEqual([0, 0]);
  });
});
