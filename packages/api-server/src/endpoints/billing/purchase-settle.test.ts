import { type Purchase, PurchaseStage, SubscriptionStatus } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { type AppError, BadGatewayError, InternalServerError, TimeoutError } from "@repo/errors";

import type { PurchaseStatus } from "../../infrastructure/payment/port";
import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestPrice,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { cleanupRaw } from "../../test/helpers";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_SECOND,
  openPage,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  createPaidSubscription,
  createTestPurchase,
  listPurchases,
  readPurchase,
} from "../../test/storefront-fixtures";

const CLAIM_MS = 30 * MS_PER_SECOND;

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const REQUESTS: [name: string, isAutoRenewAsked: boolean][] = [
  ["the same request", false],
  ["a different request", true],
];

const crossed = <T>(cases: [name: string, value: T][]): [string, T, boolean][] =>
  cases.flatMap(([name, value]) =>
    REQUESTS.map(([requestName, isAutoRenewAsked]): [string, T, boolean] => [
      `${name}, ${requestName}`,
      value,
      isAutoRenewAsked,
    ]),
  );

const startAgain = ({ api, buyer, onSale }: PurchaseStand, autoRenew: boolean) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew }));

const expectNewPage = async (
  { payment, buyer }: PurchaseStand,
  outcome: Awaited<ReturnType<typeof startAgain>>,
  retired: Purchase,
): Promise<void> => {
  const newest = payment.invoices.at(-1);

  expect(outcome).toMatchObject({ kind: "answered", answer: { pageUrl: newest?.pageUrl } });
  expect(newest?.pageUrl).not.toBe(retired.pageUrl);
  expect(payment.countCalls("createPurchase")).toBe(2);
  expect(await listPurchases(buyer.id)).toMatchObject([
    { id: retired.id, stage: "CLOSED" },
    { stage: "OPEN", pageUrl: newest?.pageUrl },
  ]);
};

const expectNothingOpened = async (
  { payment, buyer }: PurchaseStand,
  untouched: Purchase,
): Promise<void> => {
  expect(payment.countCalls("createPurchase")).toBe(1);
  expect(await listPurchases(buyer.id)).toEqual([untouched]);
};

describe("a second request while the page awaits payment", () => {
  it("gets the same page back when it is the same request", async () => {
    const stand = await createPurchaseStand(ids);
    const { answer, purchase } = await openPage(stand);

    expect(await startAgain(stand, false)).toEqual({ kind: "answered", answer });
    expect(stand.payment.countCalls("removePurchase")).toBe(0);
    await expectNothingOpened(stand, purchase);
  });

  it("gets a new page for another form, and the old one is dead", async () => {
    const stand = await createPurchaseStand(ids);
    const { invoice, purchase } = await openPage(stand);

    await expectNewPage(stand, await startAgain(stand, true), purchase);
    expect(invoice.status).toBe("EXPIRED");
  });

  it("gets a new page for another price, and the old one is dead", async () => {
    const stand = await createPurchaseStand(ids);
    const { api, buyer, onSale } = stand;
    const { invoice, purchase } = await openPage(stand);
    const otherPrice = await createTestPrice(onSale.product.id, {
      amountCents: onSale.price.amountCents,
    });

    await expectNewPage(
      stand,
      await outcomeOf(api.start(buyer.id, { priceId: otherPrice.id, autoRenew: false })),
      purchase,
    );
    expect(invoice.status).toBe("EXPIRED");
  });

  it.each([
    ["amount", { amountCents: 77_700 }],
    ["period's length", { periodCount: 2 }],
    ["period's unit", { periodUnit: "MONTH" as const }],
  ])("gets a new page after the %s was edited in place", async (_name, data) => {
    const stand = await createPurchaseStand(ids);
    const { invoice, purchase } = await openPage(stand);

    await cleanupRaw.price.update({ where: { id: stand.onSale.price.id }, data });

    await expectNewPage(stand, await startAgain(stand, false), purchase);
    expect(invoice.status).toBe("EXPIRED");
    expect((await listPurchases(stand.buyer.id)).at(-1)).toMatchObject(data);
  });

  it("gets a new page when what he buys has become another kind of purchase", async () => {
    const stand = await createPurchaseStand(ids);
    const subscription = await createPaidSubscription(stand.buyer.id, stand.onSale, {
      status: SubscriptionStatus.PAST_DUE,
      autoRenew: true,
      currentPeriodStart: new Date(PURCHASE_NOW.getTime() - 29 * MS_PER_DAY),
      currentPeriodEnd: new Date(PURCHASE_NOW.getTime() - MS_PER_DAY),
      graceEndsAt: new Date(PURCHASE_NOW.getTime() + MS_PER_DAY),
    });
    const { invoice, purchase } = await openPage(stand);

    await cleanupRaw.subscription.update({
      where: { id: subscription.id },
      data: { status: "CANCELED", canceledAt: PURCHASE_NOW, graceEndsAt: null },
    });

    await expectNewPage(stand, await startAgain(stand, false), purchase);
    expect(purchase.kind).toBe("PAY_NOW");
    expect(invoice.status).toBe("EXPIRED");
    expect((await listPurchases(stand.buyer.id)).at(-1)).toMatchObject({ kind: "NEW" });
  });
});

describe("a second request by the first read of the earlier invoice", () => {
  it.each(
    crossed<PurchaseStatus>([
      ["being paid", "PROCESSING"],
      ["held", "HELD"],
    ]),
  )("refuses over an invoice that is %s", async (_name, status, isAutoRenewAsked) => {
    const stand = await createPurchaseStand(ids);
    const { invoice, purchase } = await openPage(stand);

    invoice.status = status;

    expect(await startAgain(stand, isAutoRenewAsked)).toMatchObject({
      kind: "refused",
      code: "PAYMENT_PROCESSING",
      statusCode: 409,
    });
    expect(stand.payment.countCalls("removePurchase")).toBe(0);
    await expectNothingOpened(stand, purchase);
  });

  it.each(REQUESTS)(
    "applies a paid invoice and refuses %s once, then opens a page for the next one",
    async (_name, isAutoRenewAsked) => {
      const stand = await createPurchaseStand(ids);
      const { invoice, purchase } = await openPage(stand);

      invoice.status = "SUCCEEDED";

      expect(await startAgain(stand, isAutoRenewAsked)).toMatchObject({
        kind: "refused",
        code: "PAYMENT_PROCESSING",
      });
      expect(await readPurchase(purchase.id)).toMatchObject({ stage: "PAID" });
      expect(stand.payment.countCalls("removePurchase")).toBe(0);

      expect(await startAgain(stand, isAutoRenewAsked)).toMatchObject({
        kind: "answered",
        answer: { pageUrl: stand.payment.invoices[1]?.pageUrl },
      });
      expect(await listPurchases(stand.buyer.id)).toMatchObject([
        { id: purchase.id, stage: "PAID" },
        { stage: "OPEN", kind: "EXTENSION" },
      ]);
    },
  );

  it.each(
    crossed<PurchaseStatus>([
      ["expired", "EXPIRED"],
      ["refunded", "REFUNDED"],
    ]),
  )("opens a new page over an invoice that is %s", async (_name, status, isAutoRenewAsked) => {
    const stand = await createPurchaseStand(ids);
    const { invoice, purchase } = await openPage(stand);

    invoice.status = status;

    await expectNewPage(stand, await startAgain(stand, isAutoRenewAsked), purchase);
  });
});

const refuseRemoval = async (): Promise<void> => {
  throw new BadGatewayError("monobank failed the request");
};

describe("a second request by what the earlier invoice reads after its removal", () => {
  it.each([
    ["the removal failed", refuseRemoval],
    ["the removal answered", async () => undefined],
  ])("opens nothing while it still awaits payment and %s", async (_name, onRemove) => {
    const stand = await createPurchaseStand(ids);
    const { purchase } = await openPage(stand);

    stand.payment.hooks.onRemove = onRemove;

    expect(await startAgain(stand, true)).toMatchObject({
      kind: "refused",
      code: "BAD_GATEWAY",
      statusCode: 502,
    });
    expect(stand.payment.countCalls("removePurchase")).toBe(1);
    await expectNothingOpened(stand, purchase);
  });

  it("opens a new page when the removal failed and the invoice is dead", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase } = await openPage(stand);

    stand.payment.hooks.onRemove = async (invoice) => {
      invoice.status = "EXPIRED";
      await refuseRemoval();
    };

    await expectNewPage(stand, await startAgain(stand, true), purchase);
  });

  it.each([
    ["paid", "SUCCEEDED", "PAID"],
    ["being paid", "PROCESSING", "OPEN"],
  ] as const)(
    "refuses when the buyer's payment came first and it is %s",
    async (_name, status, stage) => {
      const stand = await createPurchaseStand(ids);
      const { purchase } = await openPage(stand);

      stand.payment.hooks.onRemove = async (invoice) => {
        invoice.status = status;
      };

      expect(await startAgain(stand, true)).toMatchObject({
        kind: "refused",
        code: "PAYMENT_PROCESSING",
      });
      expect(await readPurchase(purchase.id)).toMatchObject({ stage });
      expect(stand.payment.countCalls("createPurchase")).toBe(1);
      expect(await listPurchases(stand.buyer.id)).toHaveLength(1);
    },
  );
});

describe("a second request over a declined invoice", () => {
  it.each(REQUESTS)(
    "opens a new page for %s once the removal was answered",
    async (_name, isAutoRenewAsked) => {
      const stand = await createPurchaseStand(ids);
      const { invoice, purchase } = await openPage(stand);

      invoice.status = "FAILED";
      stand.payment.hooks.onRemove = async () => undefined;

      await expectNewPage(stand, await startAgain(stand, isAutoRenewAsked), purchase);
      expect(stand.payment.countCalls("removePurchase")).toBe(1);
    },
  );

  it.each(REQUESTS)(
    "opens nothing for %s when the removal failed",
    async (_name, isAutoRenewAsked) => {
      const stand = await createPurchaseStand(ids);
      const { invoice, purchase } = await openPage(stand);

      invoice.status = "FAILED";
      stand.payment.hooks.onRemove = refuseRemoval;

      expect(await startAgain(stand, isAutoRenewAsked)).toMatchObject({
        kind: "refused",
        code: "BAD_GATEWAY",
        statusCode: 502,
      });
      await expectNothingOpened(stand, purchase);
    },
  );

  it("opens a new page after a failed removal when the hour and 30 seconds are over", async () => {
    const stand = await createPurchaseStand(ids);
    const { invoice, purchase } = await openPage(stand);
    const deadSince = new Date(PURCHASE_NOW.getTime() + MS_PER_HOUR + CLAIM_MS);

    invoice.status = "FAILED";
    stand.payment.hooks.onRemove = refuseRemoval;
    stand.clock.set(new Date(deadSince.getTime() - 1));

    expect(await startAgain(stand, false)).toMatchObject({ kind: "refused", code: "BAD_GATEWAY" });

    stand.clock.set(deadSince);

    await expectNewPage(stand, await startAgain(stand, false), purchase);
  });
});

describe("a second request when the earlier invoice cannot be read", () => {
  it.each([
    ["the first read", 0],
    ["the read after the removal", 1],
  ])("answers the error of %s and writes nothing", async (_name, failingRead) => {
    const stand = await createPurchaseStand(ids);
    const { purchase } = await openPage(stand);

    stand.payment.hooks.beforeFetch = async (_invoice, index) => {
      if (index === failingRead) {
        throw new TimeoutError("monobank did not answer in time");
      }
    };

    expect(await startAgain(stand, true)).toMatchObject({
      kind: "refused",
      code: "TIMEOUT",
      statusCode: 504,
      message: "monobank did not answer in time",
    });
    await expectNothingOpened(stand, purchase);
  });
});

const CREATE_FAILURES: [name: string, error: AppError][] = [
  ["a timeout", new TimeoutError("monobank did not answer in time")],
  ["a 502", new BadGatewayError("monobank failed the request")],
  ["a 500", new InternalServerError("monobank rejected the request")],
];

describe("an invoice whose creation did not answer", () => {
  it.each(CREATE_FAILURES)(
    "after %s is told apart by its stage, and the next request opens a page at once",
    async (_name, error) => {
      const stand = await createPurchaseStand(ids);

      stand.payment.hooks.beforeCreate = async (_input, index) => {
        if (index === 0) {
          throw error;
        }
      };

      expect(await startAgain(stand, false)).toMatchObject({
        kind: "refused",
        code: error.code,
        statusCode: error.statusCode,
        message: error.message,
      });

      const [unconfirmed] = await listPurchases(stand.buyer.id);

      expect(unconfirmed).toMatchObject({
        stage: "UNCONFIRMED",
        providerRef: null,
        pageUrl: null,
      });

      stand.clock.advance(1);

      expect(await startAgain(stand, false)).toMatchObject({
        kind: "answered",
        answer: { pageUrl: stand.payment.invoices[0]?.pageUrl },
      });
      expect(await listPurchases(stand.buyer.id)).toMatchObject([
        { id: unconfirmed?.id, stage: "UNCONFIRMED", providerRef: null },
        { stage: "OPEN" },
      ]);
    },
  );
});

describe("a claim whose request never came back", () => {
  it("holds its place a millisecond before its 30 seconds are over", async () => {
    const stand = await createPurchaseStand(ids);
    const claimed = await createTestPurchase(
      stand.buyer.id,
      stand.onSale,
      new Date(PURCHASE_NOW.getTime() - CLAIM_MS + 1),
    );

    expect(await startAgain(stand, false)).toMatchObject({
      kind: "refused",
      code: "PURCHASE_IN_PROGRESS",
      statusCode: 409,
    });
    expect(stand.payment.calls).toEqual([]);
    expect(await listPurchases(stand.buyer.id)).toEqual([claimed]);
  });

  it("gives its place up at 30 seconds", async () => {
    const stand = await createPurchaseStand(ids);
    const claimed = await createTestPurchase(
      stand.buyer.id,
      stand.onSale,
      new Date(PURCHASE_NOW.getTime() - CLAIM_MS),
    );

    expect(await startAgain(stand, false)).toMatchObject({
      kind: "answered",
      answer: { pageUrl: stand.payment.invoices[0]?.pageUrl },
    });
    expect(await listPurchases(stand.buyer.id)).toMatchObject([
      { id: claimed.id, stage: "UNCONFIRMED", providerRef: null },
      { stage: "OPEN" },
    ]);
  });
});

describe("another athlete's purchases", () => {
  it.each([PurchaseStage.CLAIMED, PurchaseStage.OPEN, PurchaseStage.PAID])(
    "are not in the way and are not settled in the stage %s",
    async (stage) => {
      const stand = await createPurchaseStand(ids);
      const other = await createTrackedBuyer(ids);
      const providerRef = `test-invoice-${crypto.randomUUID()}`;
      const others = await createTestPurchase(other.id, stand.onSale, PURCHASE_NOW, {
        stage,
        ...(stage === PurchaseStage.CLAIMED
          ? {}
          : { providerRef, pageUrl: `https://pay.monobank.test/${providerRef}` }),
      });

      expect(await startAgain(stand, false)).toMatchObject({
        kind: "answered",
        answer: { pageUrl: stand.payment.invoices[0]?.pageUrl },
      });
      expect(stand.payment.calls.map(({ method }) => method)).toEqual(["createPurchase"]);
      expect(await readPurchase(others.id)).toEqual(others);
    },
  );
});
