import { PurchaseStage } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import {
  createPurchaseStand,
  MS_PER_HOUR,
  MS_PER_SECOND,
  openPage,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  createPaidSubscription,
  createPlanOnSale,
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

describe("the same request while Monobank still reads its page as payable", () => {
  const expiresAt = new Date(PURCHASE_NOW.getTime() + MS_PER_HOUR);
  const secondsBeforeTheEnd = (seconds: number): Date =>
    new Date(expiresAt.getTime() - seconds * MS_PER_SECOND);

  it("gets it back with 61 seconds left", async () => {
    const stand = await createPurchaseStand(ids);
    const { answer, purchase } = await openPage(stand);

    stand.clock.set(secondsBeforeTheEnd(61));

    expect(await start(stand, false)).toEqual({ kind: "answered", answer });
    expect(stand.payment.countCalls("removePurchase")).toBe(0);
    expect(await listPurchases(stand.buyer.id)).toEqual([purchase]);
  });

  it.each([
    ["with 60 seconds left", 60],
    ["after its end", -1],
  ])("gets a new one %s, and the old one is dead", async (_name, seconds) => {
    const stand = await createPurchaseStand(ids);
    const { invoice, purchase } = await openPage(stand);
    const pressedAt = secondsBeforeTheEnd(seconds);

    stand.clock.set(pressedAt);

    expect(await start(stand, false)).toMatchObject({
      kind: "answered",
      answer: {
        pageUrl: stand.payment.invoices[1]?.pageUrl,
        expiresAt: new Date(pressedAt.getTime() + MS_PER_HOUR),
      },
    });
    expect(invoice.status).toBe("EXPIRED");
    expect(await listPurchases(stand.buyer.id)).toMatchObject([
      { id: purchase.id, stage: "CLOSED" },
      { stage: "OPEN" },
    ]);
  });
});

describe("a page that is handed back", () => {
  it("names what became already paid for since it was opened", async () => {
    const shared = await createPlanOnSale(ids);
    const onSale = await createProductOnSale(ids, {
      plans: [shared, await createPlanOnSale(ids)],
    });
    const stand = await createPurchaseStand(ids, onSale);
    const { answer } = await openPage(stand);
    const covering = await createProductOnSale(ids, { plans: [shared] });
    const subscription = await createPaidSubscription(stand.buyer.id, covering, {
      autoRenew: true,
      currentPeriodStart: PURCHASE_NOW,
      currentPeriodEnd: new Date(PURCHASE_NOW.getTime() + MS_PER_HOUR),
    });

    expect(answer.alreadyPaid).toEqual([]);
    expect(await start(stand, false)).toEqual({
      kind: "answered",
      answer: {
        ...answer,
        alreadyPaid: [
          {
            planId: shared.id,
            planName: shared.name,
            subscriptionId: subscription.id,
            productId: covering.product.id,
            productTitle: covering.product.title,
          },
        ],
      },
    });
  });
});

describe("a paid purchase and a claim in the way at once", () => {
  it("answer by the claim alone, for a paid purchase is not in the way", async () => {
    const stand = await createPurchaseStand(ids);
    const { buyer, onSale, payment } = stand;
    const overlapping = await createProductOnSale(ids, { plans: onSale.plans });

    await createTestPurchase(buyer.id, overlapping, PURCHASE_NOW);
    await createTestPurchase(buyer.id, onSale, PURCHASE_NOW, {
      stage: PurchaseStage.PAID,
      deliveredAt: PURCHASE_NOW,
    });

    expect(await start(stand, false)).toMatchObject({
      kind: "refused",
      code: "PURCHASE_IN_PROGRESS",
    });
    expect(payment.calls).toEqual([]);
  });
});

describe("a claim on another product that shares a plan", () => {
  it("is not in the way once its 30 seconds are over", async () => {
    const stand = await createPurchaseStand(ids);
    const { buyer, onSale, payment } = stand;
    const dead = await createTestPurchase(
      buyer.id,
      await createProductOnSale(ids, { plans: onSale.plans }),
      new Date(PURCHASE_NOW.getTime() - 30 * MS_PER_SECOND),
    );

    expect(await start(stand, false)).toMatchObject({
      kind: "answered",
      answer: { pageUrl: payment.invoices[0]?.pageUrl },
    });
    expect(await listPurchases(buyer.id)).toMatchObject([
      { id: dead.id, stage: "UNCONFIRMED" },
      { productId: onSale.product.id, stage: "OPEN" },
    ]);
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
