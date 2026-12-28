import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { holdTransaction } from "../../test/concurrency";
import { invoiceStateOf, payInvoice, refundInvoice } from "../../test/fake-payment";
import { holdAthleteLock, untilAllWait } from "../../test/lock-waiters";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listTransactions,
  PAID_AT,
  PAID_PERIOD_END,
  readSubscriptionTo,
  storedCardOf,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_MINUTE,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { createPaidSubscription, readPurchase } from "../../test/storefront-fixtures";

import { encryptCardToken } from "./card-token-cipher";
import { recordPayment } from "./payment-record";
import { createBillingSubscriptionApi } from "./subscription";

const CANCELED_AT = new Date(PAID_AT.getTime() + MS_PER_MINUTE);
const SECOND_PERIOD_END = new Date("2027-05-05T11:05:00.000Z");
const ROW_END = new Date("2027-03-20T12:00:00.000Z");
const ROW_END_AFTER_THE_PAYMENT = new Date("2027-04-17T11:00:00.000Z");

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const record = ({ purchase, invoice }: InvoicedPurchase) =>
  recordPayment({ purchaseId: purchase.id, state: invoiceStateOf(invoice), now: CANCELED_AT });

const REFUSED_WRITES = [
  ["the subscription", "app_subscriptions", "userId"],
  ["the transaction", "app_transactions", "userId"],
  ["the purchase", "app_purchases", "userId"],
] as const;

describe("a payment that fails at a write", () => {
  it.each(REFUSED_WRITES)(
    "of %s leaves nothing behind and is applied by the next try",
    async (_name, table, column) => {
      const stand = await createPurchaseStand(ids);
      const paid = await createInvoicedPurchase(stand);

      payInvoice(paid.invoice, PAID_AT);

      const refusal = await refuseWrites({ table, column, value: stand.buyer.id });

      try {
        await expect(record(paid)).rejects.toThrow();
        expect(await refusal.countRefused()).toBeGreaterThan(0);
      } finally {
        await refusal.allow();
      }

      expect(await listTransactions(stand.buyer.id)).toEqual([]);
      expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toBeNull();
      expect(await readPurchase(paid.purchase.id)).toEqual(paid.purchase);

      await record(paid);

      expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
      expect(await readPurchase(paid.purchase.id)).toMatchObject({ stage: "PAID" });
    },
  );

  it("of its refund leaves the payment out too", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand);

    refundInvoice(paid.invoice, PAID_AT, 40_000);

    const refusal = await refuseWrites({
      table: "app_transactions",
      column: "idempotencyKey",
      value: `monobank:${paid.invoice.providerRef}:refund`,
    });

    try {
      await expect(record(paid)).rejects.toThrow();
      expect(await refusal.countRefused()).toBeGreaterThan(0);
    } finally {
      await refusal.allow();
    }

    expect(await listTransactions(stand.buyer.id)).toEqual([]);
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toBeNull();
    expect(await readPurchase(paid.purchase.id)).toEqual(paid.purchase);

    await record(paid);

    expect(await listTransactions(stand.buyer.id)).toHaveLength(2);
  });
});

describe("two paid purchases of one product, applied at once", () => {
  it("give two periods, one after the other", async () => {
    const stand = await createPurchaseStand(ids);
    const purchases = [await createInvoicedPurchase(stand), await createInvoicedPurchase(stand)];

    for (const { invoice } of purchases) {
      payInvoice(invoice, PAID_AT);
    }

    const held = await holdAthleteLock(stand.buyer.id);
    const recording = purchases.map(record);

    try {
      await untilAllWait(recording, "pg_advisory_xact_lock");
    } finally {
      await held.commit();
      await Promise.allSettled(recording);
    }

    await Promise.all(recording);

    const periods = (await listTransactions(stand.buyer.id)).map(({ periodStart, periodEnd }) => [
      periodStart,
      periodEnd,
    ]);

    expect(periods).toHaveLength(2);
    expect(periods).toEqual(
      expect.arrayContaining([
        [PAID_AT, PAID_PERIOD_END],
        [PAID_PERIOD_END, SECOND_PERIOD_END],
      ]),
    );
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      currentPeriodEnd: SECOND_PERIOD_END,
    });
  });
});

const createPaidRenewal = async (stand: PurchaseStand) => {
  const { id } = await createPaidSubscription(stand.buyer.id, stand.onSale, {
    autoRenew: true,
    currentPeriodStart: new Date(ROW_END.getTime() - 28 * MS_PER_DAY),
    currentPeriodEnd: ROW_END,
    cardToken: encryptCardToken("synthetic-card-token-00", stand.buyer.id),
  });
  const paid = await createInvoicedPurchase(stand, { autoRenew: true });

  payInvoice(paid.invoice, PAID_AT, storedCardOf(stand.buyer.id));

  return {
    pay: () => record(paid),
    cancel: () =>
      createBillingSubscriptionApi({ now: () => CANCELED_AT }).cancel(stand.buyer.id, id),
    lockRow: () =>
      holdTransaction(
        (tx) => tx.$executeRaw`SELECT 1 FROM app_subscriptions WHERE id = ${id} FOR UPDATE`,
      ),
  };
};

const expectCanceledWithThePaidPeriod = async ({ buyer, onSale }: PurchaseStand): Promise<void> => {
  expect(await readSubscriptionTo(buyer.id, onSale)).toMatchObject({
    status: "CANCELED",
    canceledAt: CANCELED_AT,
    currentPeriodEnd: ROW_END_AFTER_THE_PAYMENT,
    cardToken: null,
  });
  expect(await listTransactions(buyer.id)).toHaveLength(1);
};

describe("a cancel after the payment's instant", () => {
  it("stands when the payment is applied after it", async () => {
    const stand = await createPurchaseStand(ids);
    const { pay, cancel } = await createPaidRenewal(stand);

    await cancel();
    await pay();

    await expectCanceledWithThePaidPeriod(stand);
  });

  it("stands when the payment is applied before it", async () => {
    const stand = await createPurchaseStand(ids);
    const { pay, cancel } = await createPaidRenewal(stand);

    await pay();
    await cancel();

    await expectCanceledWithThePaidPeriod(stand);
  });

  it.each([
    ["the payment", "pay", "cancel"],
    ["the cancel", "cancel", "pay"],
  ] as const)(
    "is not lost when both wait for the row and %s came first",
    async (_name, first, second) => {
      const stand = await createPurchaseStand(ids);
      const operations = await createPaidRenewal(stand);
      const held = await operations.lockRow();
      const running: Promise<unknown>[] = [];
      const runUntilItWaits = async (name: "pay" | "cancel"): Promise<void> => {
        const operation = operations[name]();

        operation.catch(() => undefined);
        running.push(operation);
        await untilAllWait(running, "app_subscriptions");
      };

      try {
        await runUntilItWaits(first);
        await runUntilItWaits(second);
      } finally {
        await held.commit();
        await Promise.allSettled(running);
      }

      await Promise.all(running);
      await expectCanceledWithThePaidPeriod(stand);
    },
  );
});
