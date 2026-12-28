import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createInvoicedPurchase,
  listTransactions,
  PAID_AT,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_MINUTE,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  createPaidSubscription,
  createProductOnSale,
  listPurchases,
  type ProductOnSale,
  readPurchase,
} from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const start = ({ api, buyer, onSale }: PurchaseStand) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }));

const createStand = async (): Promise<PurchaseStand> => {
  const stand = await createPurchaseStand(ids);

  stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));

  return stand;
};

const withdrawPrice = async ({ onSale }: PurchaseStand): Promise<void> => {
  await cleanupRaw.price.update({ where: { id: onSale.price.id }, data: { isActive: false } });
};

const subscribe = async (
  { buyer }: PurchaseStand,
  onSale: ProductOnSale,
  autoRenew: boolean,
): Promise<void> => {
  await createPaidSubscription(buyer.id, onSale, {
    autoRenew,
    currentPeriodStart: new Date(PAID_AT.getTime() - 18 * MS_PER_DAY),
    currentPeriodEnd: new Date(PAID_AT.getTime() + 10 * MS_PER_DAY),
  });
};

const REFUSALS: [name: string, code: string, refuse: (stand: PurchaseStand) => Promise<void>][] = [
  ["the price was withdrawn", "NOT_FOR_SALE", withdrawPrice],
  [
    "his subscription renews itself",
    "ALREADY_SUBSCRIBED",
    (stand) => subscribe(stand, stand.onSale, true),
  ],
  [
    "every plan is paid for",
    "ALREADY_COVERED",
    async (stand) =>
      subscribe(stand, await createProductOnSale(ids, { plans: stand.onSale.plans }), false),
  ],
];

const PROCESSING = { kind: "refused", code: "PAYMENT_PROCESSING", statusCode: 409 };

describe("a start that the rules of the sale refuse, over an open page of his", () => {
  it.each(REFUSALS)(
    "applies the page that turns out paid and says so when %s",
    async (_name, _code, refuse) => {
      const stand = await createStand();
      const { purchase, invoice } = await createInvoicedPurchase(stand);

      await refuse(stand);
      payInvoice(invoice, PAID_AT);

      expect(await start(stand)).toMatchObject(PROCESSING);
      expect(await readPurchase(purchase.id)).toMatchObject({ stage: "PAID" });
      expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    },
  );

  it("applies the paid page of another product that shares a plan with it", async () => {
    const stand = await createStand();
    const asked = await createProductOnSale(ids, { plans: stand.onSale.plans });
    const { purchase, invoice } = await createInvoicedPurchase(stand);

    await withdrawPrice({ ...stand, onSale: asked });
    payInvoice(invoice, PAID_AT);

    expect(await start({ ...stand, onSale: asked })).toMatchObject(PROCESSING);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "PAID" });
  });

  it.each(REFUSALS)(
    "is refused, and the page is removed, when it is unpaid and %s",
    async (...refusal) => {
      const [, code, refuse] = refusal;
      const stand = await createStand();
      const { purchase, invoice } = await createInvoicedPurchase(stand);

      await refuse(stand);

      expect(await start(stand)).toMatchObject({ kind: "refused", code });
      expect(await listTransactions(stand.buyer.id)).toEqual([]);
      expect(stand.payment.countCalls("createPurchase")).toBe(0);
      expect(invoice.status).toBe("EXPIRED");
      expect(await readPurchase(purchase.id)).toMatchObject({ stage: "CLOSED" });
    },
  );

  it.each([
    ["is being paid", { status: "PROCESSING" }],
    ["is paid and held", { status: "HELD" }],
    ["was paid by another amount", { status: "SUCCEEDED", facts: { amountCents: 1 } }],
  ] as const)("says that a payment is processed when the page %s", async (_name, seen) => {
    const stand = await createStand();
    const { purchase, invoice } = await createInvoicedPurchase(stand);

    await withdrawPrice(stand);
    invoice.status = seen.status;
    invoice.facts = { ...invoice.facts, ...("facts" in seen ? seen.facts : {}) };

    expect(await start(stand)).toMatchObject(PROCESSING);
    expect(await readPurchase(purchase.id)).toEqual(purchase);
    expect(await listTransactions(stand.buyer.id)).toEqual([]);
    expect(stand.payment.countCalls("removePurchase")).toBe(0);
  });

  it("is refused as before when the page cannot be read, and the failure is reported", async () => {
    const stand = await createStand();
    const { purchase } = await createInvoicedPurchase(stand);
    const { reports } = observeBilling();

    await withdrawPrice(stand);
    stand.payment.hooks.beforeFetch = async () => {
      throw new TimeoutError("monobank did not answer in time");
    };

    expect(await start(stand)).toMatchObject({ kind: "refused", code: "NOT_FOR_SALE" });
    expect(reports).toHaveLength(1);
    expect(await readPurchase(purchase.id)).toEqual(purchase);
  });
});

describe("a priced start whose price becomes 0 before its claim", () => {
  it("is asked to try again and writes nothing", async () => {
    const stand = await createStand();
    const elsewhere = { ...stand, onSale: await createProductOnSale(ids) };
    const { purchase } = await createInvoicedPurchase(elsewhere);

    stand.payment.hooks.beforeFetch = async () => {
      await cleanupRaw.price.update({
        where: { id: stand.onSale.price.id },
        data: { amountCents: 0 },
      });
    };

    expect(await start(stand)).toMatchObject({ kind: "refused", code: "PURCHASE_IN_PROGRESS" });
    expect(stand.payment.countCalls("createPurchase")).toBe(0);
    expect(await listPurchases(stand.buyer.id)).toMatchObject([{ id: purchase.id }]);
    expect(await listTransactions(stand.buyer.id)).toEqual([]);
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toBeNull();
  });
});
