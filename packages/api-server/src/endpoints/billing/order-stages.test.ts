import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { holdTransaction } from "../../test/concurrency";
import { payInvoice, refundInvoice } from "../../test/fake-payment";
import { untilAllWait } from "../../test/lock-waiters";
import {
  cleanupOrderFixtures,
  createOrderStand,
  listOrdersFor,
  listPurchasesFor,
  type OrderStand,
  readAccount,
  readOrder,
} from "../../test/order-fixtures";
import {
  buyAsStranger,
  type OpenedOrder,
  openOrder,
  payPage,
  requestOf,
  tellOrder,
} from "../../test/order-flows";
import { listTransactions } from "../../test/payment-fixtures";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const payWrongSum = async (stand: OrderStand): Promise<OpenedOrder> => {
  const opened = await openOrder(stand);

  payPage(stand, opened);
  opened.invoice.facts = { ...opened.invoice.facts, amountCents: 1 };
  await tellOrder(stand, opened);

  return opened;
};

const SETTLED: [
  name: string,
  settle: (stand: OrderStand) => Promise<OpenedOrder>,
  left: Record<string, unknown>,
][] = [
  ["a paid order", buyAsStranger, { stage: "PAID" }],
  ["an order with a wrong sum", payWrongSum, { stage: "UNCONFIRMED", failureCode: "MISMATCH" }],
];

describe("a late message that the page is over", () => {
  it.each(SETTLED)("does not close %s", async (_name, settle, left) => {
    const stand = await createOrderStand(ids);
    const { invoice, order } = await settle(stand);

    await stand.webhook.receive(stand.payment.tell(invoice, { told: { status: "EXPIRED" } }));

    expect(await readOrder(order.id)).toMatchObject(left);
  });
});

describe("a payment recorded while a full refund of it is being read", () => {
  it("stays a purchase, and the refund is written to it", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);
    const { invoice, order, email, secret } = opened;

    payPage(stand, opened);

    const paid = stand.payment.tell(invoice);

    refundInvoice(invoice, stand.clock.now());

    const refunded = stand.payment.tell(invoice);

    stand.payment.hooks.beforeFetch = async (_invoice, index) => {
      if (index === 0) {
        payInvoice(invoice, stand.clock.now());
        await stand.webhook.receive(paid);
        refundInvoice(invoice, stand.clock.now());
      }
    };
    await stand.webhook.receive(refunded);

    const { id: userId } = await readAccount(email);

    expect(await readOrder(order.id)).toMatchObject({ stage: "PAID", purchaseId: order.id });
    expect((await listTransactions(userId)).map(({ kind }) => kind).sort()).toEqual([
      "ONE_OFF",
      "REFUND",
    ]);
    expect(await stand.orders.readStatus(secret)).toMatchObject({ state: "NOT_PAID" });
  });
});

describe("a payment told before the page was written down", () => {
  it("stays paid when the page comes to be written", async () => {
    const stand = await createOrderStand(ids);
    const { port } = stand.payment;
    const createPurchase = port.createPurchase.bind(port);

    port.createPurchase = async (input) => {
      const page = await createPurchase(input);
      const invoice = stand.payment.invoiceAt(page.redirectUrl);

      payInvoice(invoice, stand.clock.now());
      await stand.webhook.receive(stand.payment.tell(invoice));

      return page;
    };

    await expect(stand.orders.start(requestOf(stand))).rejects.toMatchObject({ statusCode: 500 });
    expect(await listOrdersFor(stand)).toMatchObject([{ stage: "PAID" }]);
    expect(await listPurchasesFor(stand)).toMatchObject([{ stage: "PAID" }]);
  });
});

describe("one message of a payment received twice at once", () => {
  it("succeeds both times and makes one purchase", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    payPage(stand, opened);

    const message = stand.payment.tell(opened.invoice);
    const lock = `billing-address:${opened.email}`;
    const address = await holdTransaction(
      (tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lock}))`,
    );
    const received = [stand.webhook.receive(message), stand.webhook.receive(message)];

    try {
      await untilAllWait(received, "pg_advisory_xact_lock");
    } finally {
      await address.commit();
    }

    expect((await Promise.allSettled(received)).map(({ status }) => status)).toEqual([
      "fulfilled",
      "fulfilled",
    ]);
    expect(await listPurchasesFor(stand)).toHaveLength(1);
    expect(await listTransactions((await readAccount(opened.email)).id)).toHaveLength(1);
  });
});
