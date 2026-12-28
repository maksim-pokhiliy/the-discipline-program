import { PurchaseStage } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestProductPlan,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import {
  answersOf,
  holdTransaction,
  outcomeOf,
  untilBlockedOrSettled,
} from "../../test/concurrency";
import { type LedgerInvoice, payablePagesHandedOut } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createPurchaseStand,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  MS_PER_SECOND,
  openPage,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  createPlanOnSale,
  createProductOnSale,
  createTestPurchase,
  listPurchases,
  readPurchase,
} from "../../test/storefront-fixtures";

const CLAIM_MS = 30 * MS_PER_SECOND;
const MAX_ROUNDS = 3;

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const start = ({ api, buyer, onSale }: PurchaseStand, autoRenew = false) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew }));

const addInvoice = ({ payment }: PurchaseStand, input: LedgerInvoice["input"]): LedgerInvoice => {
  const providerRef = `test-invoice-${crypto.randomUUID()}`;
  const invoice: LedgerInvoice = {
    providerRef,
    pageUrl: `https://pay.monobank.test/${providerRef}`,
    input,
    status: "AWAITING_PAYMENT",
  };

  payment.invoices.push(invoice);

  return invoice;
};

describe("the instant of a claim", () => {
  it("is the decision's and not the request's when settling took longer than a claim", async () => {
    const stand = await createPurchaseStand(ids);

    await openPage(stand);
    stand.payment.hooks.beforeFetch = async () => stand.clock.advance(CLAIM_MS);

    expect(await start(stand, true)).toMatchObject({ kind: "answered" });

    const claimedAt = new Date(PURCHASE_NOW.getTime() + MS_PER_MINUTE + 2 * CLAIM_MS);

    expect((await listPurchases(stand.buyer.id)).at(-1)).toMatchObject({
      createdAt: claimedAt,
      expiresAt: new Date(claimedAt.getTime() + MS_PER_HOUR),
    });
  });

  it("is read after the athlete's lock was waited for", async () => {
    const stand = await createPurchaseStand(ids);
    const held = await holdTransaction(
      (tx) =>
        tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing-purchase:${stand.buyer.id}`}))`,
    );
    const starting = start(stand);

    try {
      expect(await untilBlockedOrSettled("pg_advisory_xact_lock", starting)).toBe("blocked");
      stand.clock.advance(CLAIM_MS);
    } finally {
      await held.commit();
    }

    expect(await starting).toMatchObject({ kind: "answered" });
    expect(await listPurchases(stand.buyer.id)).toMatchObject([
      { createdAt: new Date(PURCHASE_NOW.getTime() + CLAIM_MS) },
    ]);
  });
});

describe("a claim that is published at the moment it is taken over", () => {
  it("is met as an open page and no second payable page appears", async () => {
    const stand = await createPurchaseStand(ids);
    const { api, buyer, onSale } = stand;

    await api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false });

    const [template] = stand.payment.invoices;
    const claimed = await createTestPurchase(
      buyer.id,
      onSale,
      new Date(PURCHASE_NOW.getTime() - CLAIM_MS),
    );

    if (template === undefined) {
      throw new Error("the first page was not opened");
    }

    await cleanupRaw.purchase.updateMany({
      where: { userId: buyer.id, stage: PurchaseStage.OPEN },
      data: { stage: PurchaseStage.CLOSED },
    });
    template.status = "EXPIRED";

    const late = addInvoice(stand, template.input);
    const held = await holdTransaction((tx) =>
      tx.purchase.update({
        where: { id: claimed.id },
        data: { stage: "OPEN", providerRef: late.providerRef, pageUrl: late.pageUrl },
      }),
    );
    const starting = start(stand);

    try {
      expect(await untilBlockedOrSettled("app_purchases", starting)).toBe("blocked");
    } finally {
      await held.commit();
    }

    expect(await starting).toMatchObject({ kind: "answered", answer: { pageUrl: late.pageUrl } });
    expect(await readPurchase(claimed.id)).toMatchObject({ stage: "OPEN" });
    expect(stand.payment.countCalls("createPurchase")).toBe(1);
  });
});

describe("two open pages whose products come to share a plan", () => {
  it("leave one payable page when the first is asked for again", async () => {
    const stand = await createPurchaseStand(ids);
    const other = await createProductOnSale(ids);
    const { answer } = await openPage(stand);
    const otherPage = await openPage({ ...stand, onSale: other });
    const [plan] = other.plans;

    await createTestProductPlan(stand.onSale.product.id, plan?.id ?? "");

    const again = await start(stand);

    expect(again).toMatchObject({ kind: "answered", answer: { pageUrl: answer.pageUrl } });
    expect(
      payablePagesHandedOut(stand.payment, [answer, otherPage.answer, ...answersOf([again])]),
    ).toEqual([answer.pageUrl]);
    expect(await readPurchase(otherPage.purchase.id)).toMatchObject({ stage: "CLOSED" });
  });
});

const startWhileThePlanIsSwapped = async (stand: PurchaseStand) => {
  const productId = stand.onSale.product.id;
  const plan = await createPlanOnSale(ids);
  const held = await holdTransaction(
    (tx) => tx.$executeRaw`LOCK TABLE app_subscriptions IN ACCESS EXCLUSIVE MODE`,
  );
  const starting = start(stand);

  try {
    expect(await untilBlockedOrSettled("app_subscriptions", starting)).toBe("blocked");
    await cleanupRaw.productPlan.deleteMany({ where: { productId } });
    await createTestProductPlan(productId, plan.id);
  } finally {
    await held.commit();
  }

  return starting;
};

describe("a product whose plan is swapped while a start reads it", () => {
  it("still meets its own open page", async () => {
    const stand = await createPurchaseStand(ids);
    const { answer } = await openPage(stand);

    expect(await startWhileThePlanIsSwapped(stand)).toEqual({ kind: "answered", answer });
    expect(stand.payment.countCalls("createPurchase")).toBe(1);
  });

  it("does not meet its own paid purchase", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase } = await openPage(stand);

    await cleanupRaw.purchase.update({
      where: { id: purchase.id },
      data: { stage: "PAID", deliveredAt: PURCHASE_NOW },
    });

    expect(await startWhileThePlanIsSwapped(stand)).toMatchObject({
      kind: "answered",
      answer: { pageUrl: stand.payment.invoices[1]?.pageUrl },
    });
    expect(stand.payment.countCalls("createPurchase")).toBe(2);
  });
});

describe("another athlete's claim that ran out of time", () => {
  it("is not taken over", async () => {
    const stand = await createPurchaseStand(ids);
    const other = await createTrackedBuyer(ids);
    const startedAt = new Date(PURCHASE_NOW.getTime() - CLAIM_MS);
    const claimed = await createTestPurchase(other.id, stand.onSale, startedAt);

    expect(await start(stand)).toMatchObject({ kind: "answered" });
    expect(await readPurchase(claimed.id)).toEqual(claimed);
  });
});

describe("a request that finds another open page in every round", () => {
  it("gives up after three rounds and opens nothing", async () => {
    const stand = await createPurchaseStand(ids);
    const { api, payment, buyer, onSale } = stand;

    await openPage(stand);
    payment.hooks.onRemove = async (invoice) => {
      invoice.status = "EXPIRED";

      const next = addInvoice(stand, invoice.input);

      await createTestPurchase(buyer.id, onSale, stand.clock.now(), {
        stage: PurchaseStage.OPEN,
        providerRef: next.providerRef,
        pageUrl: next.pageUrl,
      });
    };

    expect(
      await outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: true })),
    ).toMatchObject({ kind: "refused", code: "PURCHASE_IN_PROGRESS" });
    expect(payment.countCalls("removePurchase")).toBe(MAX_ROUNDS);
    expect(payment.countCalls("createPurchase")).toBe(1);
  });
});

describe("a call to Monobank", () => {
  it("is made with no transaction open and the athlete's lock free", async () => {
    const stand = await createPurchaseStand(ids);
    const seen: { isLockFree: boolean; openTransactions: number }[] = [];

    const look = async (): Promise<void> => {
      const [state] = await cleanupRaw.$queryRaw<
        { isLockFree: boolean; openTransactions: number }[]
      >`
        select pg_try_advisory_xact_lock(hashtext(${`billing-purchase:${stand.buyer.id}`})) as "isLockFree",
          (select count(*)::int from pg_stat_activity
            where datname = current_database() and state like 'idle in transaction%') as "openTransactions"`;

      if (state !== undefined) {
        seen.push(state);
      }
    };

    stand.payment.hooks.beforeCreate = look;
    stand.payment.hooks.beforeFetch = look;
    stand.payment.hooks.onRemove = async (invoice) => {
      await look();
      invoice.status = "EXPIRED";
    };

    await openPage(stand);
    expect(await start(stand, true)).toMatchObject({ kind: "answered" });
    expect(seen).toEqual(
      Array.from({ length: 5 }, () => ({ isLockFree: true, openTransactions: 0 })),
    );
  });
});
