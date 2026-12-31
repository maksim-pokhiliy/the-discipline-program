import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BadGatewayError, ServiceUnavailableError, TimeoutError } from "@repo/errors";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import {
  cleanupOrderFixtures,
  createAccount,
  createOrderStand,
  findAccount,
  listLinksOf,
  listOrdersFor,
  listPurchasesFor,
  newEmail,
  type OrderStand,
} from "../../test/order-fixtures";
import { BUYER_NAME, openOrder, PLATFORM_URL, requestOf, SITE_URL } from "../../test/order-flows";
import { MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import {
  createPlanOnSale,
  createProductOnSale,
  type ProductOnSale,
} from "../../test/storefront-fixtures";

import { createBillingOrderApi } from "./order";

const UNKNOWN_PRICE_ID = "cjld2cjxh0000qzrmn831i7rn";
const SECRET = /^[\w-]{43}$/;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const expectNothingStarted = async (stand: OrderStand): Promise<void> => {
  expect(await listOrdersFor(stand)).toEqual([]);
  expect(stand.payment.calls).toEqual([]);
};

describe("a start for an address of nobody", () => {
  it("gives monobank's page for an hour and nothing else in the answer", async () => {
    const stand = await createOrderStand(ids);
    const answer = await stand.orders.start(requestOf(stand));

    expect(answer).toEqual({
      outcome: "PAGE",
      pageUrl: stand.payment.invoices[0]?.pageUrl,
      expiresAt: after(PURCHASE_NOW, MS_PER_HOUR),
    });
    expect(stand.payment.invoices).toHaveLength(1);
  });

  it("keeps the terms, the buyer's words and the invoice, and makes no account and no purchase", async () => {
    const stand = await createOrderStand(ids);
    const { price, product } = stand.onSale;
    const email = newEmail();

    await stand.orders.start(
      requestOf(stand, {
        autoRenew: true,
        email: `  ${email.toUpperCase()} `,
        name: `  ${BUYER_NAME} `,
        locale: "uk",
      }),
    );

    expect(await listOrdersFor(stand)).toMatchObject([
      {
        stage: "OPEN",
        productId: product.id,
        priceId: price.id,
        autoRenew: true,
        amountCents: price.amountCents,
        currency: price.currency,
        periodCount: price.periodCount,
        periodUnit: price.periodUnit,
        name: BUYER_NAME,
        email,
        locale: "uk",
        providerRef: stand.payment.invoices[0]?.providerRef,
        purchaseId: null,
        isAccountOpened: false,
        failureCode: null,
        createdAt: PURCHASE_NOW,
      },
    ]);
    expect(await findAccount(email)).toBeNull();
    expect(await listPurchasesFor(stand)).toEqual([]);
  });

  it("makes an order, a page and a secret of its own for each repeat of the same body", async () => {
    const stand = await createOrderStand(ids);
    const email = newEmail();
    const opened = [await openOrder(stand, { email }), await openOrder(stand, { email })];

    expect(new Set(opened.map(({ answer }) => answer.pageUrl)).size).toBe(2);
    expect(new Set(opened.map(({ secret }) => secret)).size).toBe(2);
    expect(new Set(opened.map(({ order }) => order.id)).size).toBe(2);
    expect(await listOrdersFor(stand)).toHaveLength(2);
  });
});

describe("the invoice of an order", () => {
  it("differs from the invoice of an athlete's purchase by its reference and its return address", async () => {
    const stand = await createOrderStand(ids);
    const { invoice, order, secret } = await openOrder(stand);

    await stand.api.start(stand.buyer.id, { priceId: stand.onSale.price.id, autoRenew: false });

    const ofAthlete = stand.payment.invoices[1]?.input;

    expect(invoice.input).toEqual({
      ...ofAthlete,
      reference: order.id,
      redirectUrl: `${SITE_URL}/purchase?secret=${secret}`,
      storeCard: null,
    });
    expect(invoice.input).toMatchObject({
      amountCents: stand.onSale.price.amountCents,
      validitySeconds: 3_600,
      webhookUrl: `${PLATFORM_URL}/api/billing/monobank/webhook`,
    });
  });

  it("asks for a card in a wallet of the order only when the purchase renews", async () => {
    const stand = await createOrderStand(ids);
    const renewing = await openOrder(stand, { autoRenew: true });
    const oneOff = await openOrder(stand, { autoRenew: false });

    expect(renewing.invoice.input.storeCard).toEqual({ walletId: renewing.order.id });
    expect(oneOff.invoice.input.storeCard).toBeNull();
  });

  it("carries a secret of 43 characters, of which the database keeps only a hash", async () => {
    const stand = await createOrderStand(ids);
    const { order, secret } = await openOrder(stand);

    expect(secret).toMatch(SECRET);
    expect(order.secretHash).toEqual(expect.any(String));
    expect(JSON.stringify(order)).not.toContain(secret);
  });
});

describe("the language of a start", () => {
  it("is kept when it is well formed and the catalog does not hold it", async () => {
    const stand = await createOrderStand(ids);
    const { order } = await openOrder(stand, { locale: "xq" });

    expect(order.locale).toBe("xq");
  });

  it.each(["pt-br", "api", "u1"])("%s is refused, as the catalog refuses it", async (locale) => {
    const stand = await createOrderStand(ids);
    const outcome = await outcomeOf(stand.orders.start(requestOf(stand, { locale })));

    expect(outcome).toMatchObject({ kind: "refused", statusCode: 400, code: "VALIDATION_ERROR" });
    await expectNothingStarted(stand);
  });
});

type Refusal = {
  name: string;
  reason: string;
  autoRenew?: boolean;
  sell: () => Promise<ProductOnSale>;
};

const REFUSALS: Refusal[] = [
  {
    name: "a product switched off",
    reason: "PRODUCT_INACTIVE",
    sell: () => createProductOnSale(ids, { product: { isActive: false } }),
  },
  {
    name: "a deleted product",
    reason: "PRODUCT_INACTIVE",
    sell: () => createProductOnSale(ids, { product: { deletedAt: PURCHASE_NOW } }),
  },
  {
    name: "a product without a plan",
    reason: "NO_PLAN",
    sell: () => createProductOnSale(ids, { plans: [] }),
  },
  {
    name: "an archived plan",
    reason: "PLAN_NOT_DELIVERABLE",
    sell: async () =>
      createProductOnSale(ids, { plans: [await createPlanOnSale(ids, { status: "ARCHIVED" })] }),
  },
  {
    name: "a price switched off",
    reason: "PRICE_INACTIVE",
    sell: () => createProductOnSale(ids, { price: { isActive: false } }),
  },
  {
    name: "a renewal of a price that cannot renew",
    reason: "AUTO_RENEW_NOT_OFFERED",
    autoRenew: true,
    sell: () => createProductOnSale(ids, { price: { autoRenew: false } }),
  },
  {
    name: "a free price",
    reason: "FREE_PRICE",
    sell: () => createProductOnSale(ids, { price: { amountCents: 0 } }),
  },
];

describe("a start of what is not for sale", () => {
  it.each(REFUSALS)("is refused with its reason: $name", async ({ reason, autoRenew, sell }) => {
    const stand = await createOrderStand(ids, await sell());
    const request = requestOf(stand, { autoRenew: autoRenew ?? false });

    expect(await outcomeOf(stand.orders.start(request))).toMatchObject({
      kind: "refused",
      statusCode: 409,
      code: "NOT_FOR_SALE",
      details: { reason },
    });
    await expectNothingStarted(stand);
  });

  it("answers 404 for a price that does not exist", async () => {
    const stand = await createOrderStand(ids);
    const request = requestOf(stand, { priceId: UNKNOWN_PRICE_ID });

    expect(await outcomeOf(stand.orders.start(request))).toMatchObject({
      kind: "refused",
      statusCode: 404,
      code: "NOT_FOUND",
    });
    await expectNothingStarted(stand);
  });
});

describe("a start that gets no page from the bank", () => {
  it.each([
    ["refuses", 502, () => new BadGatewayError("monobank refused")],
    ["does not answer in time", 504, () => new TimeoutError("monobank did not answer in time")],
  ])("leaves the order without a page when the bank %s", async (_name, statusCode, toError) => {
    const stand = await createOrderStand(ids);

    stand.payment.hooks.beforeCreate = async () => {
      throw toError();
    };

    expect(await outcomeOf(stand.orders.start(requestOf(stand)))).toMatchObject({
      kind: "refused",
      statusCode,
    });
    expect(await listOrdersFor(stand)).toMatchObject([{ stage: "CLAIMED", providerRef: null }]);
  });

  it("writes nothing when the variables of the bank are missing", async () => {
    const stand = await createOrderStand(ids);
    const { start } = createBillingOrderApi({
      getPayment: () => {
        throw new ServiceUnavailableError("payments are not configured");
      },
      now: stand.clock.now,
    });

    expect(await outcomeOf(start(requestOf(stand)))).toMatchObject({
      kind: "refused",
      statusCode: 503,
    });
    await expectNothingStarted(stand);
  });
});

describe("a start for an athlete without a password", () => {
  it("gives him a page and leaves his account and his links as they are", async () => {
    const stand = await createOrderStand(ids);
    const athlete = await createAccount(ids);
    const { order } = await openOrder(stand, { email: athlete.email });

    expect(order).toMatchObject({ stage: "OPEN", email: athlete.email, name: BUYER_NAME });
    expect(await findAccount(athlete.email)).toEqual(athlete);
    expect(await listLinksOf(athlete.id)).toEqual([]);
    expect(await listPurchasesFor(stand)).toEqual([]);
  });
});
