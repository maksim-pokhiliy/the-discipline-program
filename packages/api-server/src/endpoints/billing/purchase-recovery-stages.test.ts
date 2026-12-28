import { type PurchaseStage } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice, refundInvoice } from "../../test/fake-payment";
import {
  createAppliedPurchase,
  createInvoicedPurchase,
  type InvoicedPurchase,
  listLiveEnrollments,
  listTransactions,
  PAID_AT,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { createProductOnSale, listPurchases, readPurchase } from "../../test/storefront-fixtures";

const NOW = new Date(PAID_AT.getTime() + MS_PER_MINUTE);

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const start = ({ api, buyer, onSale }: PurchaseStand) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }));

const startAnotherProduct = async (stand: PurchaseStand): Promise<void> => {
  expect(await start({ ...stand, onSale: await createProductOnSale(ids) })).toMatchObject({
    kind: "answered",
    answer: { pageUrl: stand.payment.invoices.at(-1)?.pageUrl },
  });
};

const createStand = async (): Promise<PurchaseStand> => {
  const stand = await createPurchaseStand(ids);

  stand.clock.set(NOW);

  return stand;
};

const loseTheMessage = async (
  { payment, webhook }: PurchaseStand,
  { invoice }: InvoicedPurchase,
): Promise<void> => {
  payment.hooks.beforeFetch = async () => {
    throw new TimeoutError("monobank did not answer in time");
  };

  expect(await outcomeOf(webhook.receive(payment.tell(invoice)))).toMatchObject({
    code: "TIMEOUT",
  });

  payment.hooks.beforeFetch = undefined;
};

describe("a purchase whose work was left unfinished", () => {
  it("is delivered without a call to Monobank when its payment is written down", async () => {
    const stand = await createStand();
    const { purchase } = await createAppliedPurchase(stand);

    await startAnotherProduct(stand);

    expect(await readPurchase(purchase.id)).toMatchObject({ deliveredAt: expect.any(Date) });
    expect(await listLiveEnrollments(stand.buyer.id)).toHaveLength(1);
    expect(stand.payment.calls.map(({ method }) => method)).toEqual(["createPurchase"]);
  });

  it("is delivered by a start of the same product, which goes on to its page", async () => {
    const stand = await createStand();
    const { purchase } = await createAppliedPurchase(stand);

    expect(await start(stand)).toMatchObject({
      kind: "answered",
      answer: { pageUrl: stand.payment.invoices.at(-1)?.pageUrl },
    });
    expect(await readPurchase(purchase.id)).toMatchObject({ deliveredAt: expect.any(Date) });
    expect(await listLiveEnrollments(stand.buyer.id)).toHaveLength(1);
    expect(await listPurchases(stand.buyer.id)).toMatchObject([
      { stage: "PAID" },
      { stage: "OPEN", kind: "EXTENSION" },
    ]);
  });

  it("is settled when it was marked as paid and never applied", async () => {
    const stand = await createStand();
    const paid = await createInvoicedPurchase(stand, { stage: "PAID" });

    payInvoice(paid.invoice, PAID_AT);
    await startAnotherProduct(stand);

    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    expect(await readPurchase(paid.purchase.id)).toMatchObject({ deliveredAt: expect.any(Date) });
    expect(await listLiveEnrollments(stand.buyer.id)).toHaveLength(1);
  });

  it.each<PurchaseStage>(["CLOSED", "UNCONFIRMED"])(
    "is settled in the stage %s when a success message was left unfinished",
    async (stage) => {
      const stand = await createStand();
      const paid = await createInvoicedPurchase(stand, { stage });

      payInvoice(paid.invoice, PAID_AT);
      await loseTheMessage(stand, paid);
      await startAnotherProduct(stand);

      expect(await readPurchase(paid.purchase.id)).toMatchObject({
        stage: "PAID",
        providerRef: paid.invoice.providerRef,
        deliveredAt: expect.any(Date),
      });
      expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    },
  );

  it.each([
    ["in full", undefined, { status: "EXPIRED" }, 0],
    ["in part", 40_000, { status: "ACTIVE" }, 1],
  ])(
    "is refunded before it is delivered when a message told that it came back %s",
    async (_name, returnedCents, row, enrollments) => {
      const stand = await createStand();
      const paid = await createAppliedPurchase(stand);

      refundInvoice(paid.invoice, NOW, returnedCents);
      await loseTheMessage(stand, paid);
      await startAnotherProduct(stand);

      expect(await listTransactions(stand.buyer.id)).toMatchObject([
        { kind: "ONE_OFF" },
        { kind: "REFUND", amountCents: returnedCents ?? paid.purchase.amountCents },
      ]);
      expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject(row);
      expect(await listLiveEnrollments(stand.buyer.id)).toHaveLength(enrollments);
      expect(await readPurchase(paid.purchase.id)).toMatchObject({
        deliveredAt: expect.any(Date),
      });
    },
  );

  it("is asked about again when the read showed less returned than its message told", async () => {
    const stand = await createStand();
    const paid = await createAppliedPurchase(stand, { purchase: { deliveredAt: PAID_AT } });
    const message = stand.payment.tell(paid.invoice, { told: { returnedCents: 40_000 } });

    expect(await outcomeOf(stand.webhook.receive(message))).toMatchObject({ statusCode: 502 });

    refundInvoice(paid.invoice, NOW, 40_000);
    await startAnotherProduct(stand);

    expect(await listTransactions(stand.buyer.id)).toMatchObject([
      { kind: "ONE_OFF" },
      { kind: "REFUND", amountCents: 40_000 },
    ]);
  });

  it("is refunded when it was delivered and its reversal was left unfinished", async () => {
    const stand = await createStand();
    const paid = await createAppliedPurchase(stand, { purchase: { deliveredAt: PAID_AT } });

    refundInvoice(paid.invoice, NOW);
    await loseTheMessage(stand, paid);
    await startAnotherProduct(stand);

    expect(await listTransactions(stand.buyer.id)).toMatchObject([
      { kind: "ONE_OFF" },
      { kind: "REFUND", amountCents: paid.purchase.amountCents },
    ]);
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      status: "EXPIRED",
    });
  });
});

describe("what is in the way of a start of the same product", () => {
  it("is no paid and delivered purchase", async () => {
    const stand = await createStand();

    await createAppliedPurchase(stand, { purchase: { deliveredAt: PAID_AT } });

    expect(await start(stand)).toMatchObject({
      kind: "answered",
      answer: { pageUrl: stand.payment.invoices.at(-1)?.pageUrl },
    });
    expect(await listPurchases(stand.buyer.id)).toMatchObject([
      { stage: "PAID" },
      { stage: "OPEN", kind: "EXTENSION" },
    ]);
    expect(stand.payment.countCalls("fetchPurchase")).toBe(0);
  });

  it("is no purchase that was refunded", async () => {
    const stand = await createStand();
    const paid = await createInvoicedPurchase(stand);

    refundInvoice(paid.invoice, NOW);
    await stand.webhook.receive(stand.payment.tell(paid.invoice));

    expect(await start(stand)).toMatchObject({
      kind: "answered",
      answer: { pageUrl: stand.payment.invoices.at(-1)?.pageUrl },
    });
    expect(await listPurchases(stand.buyer.id)).toMatchObject([
      { stage: "CLOSED" },
      { stage: "OPEN", kind: "NEW" },
    ]);
  });
});

describe("an open page that came back in full before the next start of the same product", () => {
  it("is written down with its refund, and the start goes on to a new page", async () => {
    const stand = await createStand();
    const { purchase, invoice } = await createInvoicedPurchase(stand);

    refundInvoice(invoice, NOW);

    expect(await start(stand)).toMatchObject({
      kind: "answered",
      answer: { pageUrl: stand.payment.invoices.at(-1)?.pageUrl },
    });
    expect(await listTransactions(stand.buyer.id)).toMatchObject([
      { kind: "ONE_OFF", providerTxId: invoice.providerRef, periodStart: null, periodEnd: null },
      { kind: "REFUND", providerTxId: invoice.providerRef, amountCents: purchase.amountCents },
    ]);
    expect(await listPurchases(stand.buyer.id)).toMatchObject([
      { id: purchase.id, stage: "CLOSED" },
      { stage: "OPEN", kind: "NEW" },
    ]);
  });
});
