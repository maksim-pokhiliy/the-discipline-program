import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import {
  invoiceStateOf,
  type LedgerInvoice,
  payInvoice,
  refundInvoice,
} from "../../test/fake-payment";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listEventsOf,
  listTransactions,
  PAID_AT,
  PAID_PERIOD_END,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";

import { recordPayment } from "./payment-record";
import { recordWebhookEvent } from "./webhook-ledger";

const minutesAfterPayment = (minutes: number): Date =>
  new Date(PAID_AT.getTime() + minutes * MS_PER_MINUTE);

const NOW = minutesAfterPayment(30);
const REPORTED_LATER_AT = minutesAfterPayment(20);
const REPORTED_LATER_PERIOD_END = new Date(PAID_PERIOD_END.getTime() + 20 * MS_PER_MINUTE);

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const storeMessage = async (
  { payment }: PurchaseStand,
  invoice: LedgerInvoice,
  now: Date,
): Promise<void> => {
  const { rawBody } = payment.tell(invoice);

  await recordWebhookEvent({ rawBody, state: payment.port.parseWebhook(rawBody), now });
};

const record = ({ purchase, invoice }: InvoicedPurchase, now = NOW) =>
  recordPayment({ purchaseId: purchase.id, state: invoiceStateOf(invoice), now });

const readPaymentRow = async ({ buyer }: PurchaseStand) => {
  const [paymentRow] = await listTransactions(buyer.id);

  return paymentRow;
};

describe("the instant of a payment", () => {
  it("is the success message's when the status read names a later one", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand);

    payInvoice(paid.invoice, PAID_AT);
    await storeMessage(stand, paid.invoice, NOW);
    payInvoice(paid.invoice, REPORTED_LATER_AT);
    await record(paid);

    expect(await readPaymentRow(stand)).toMatchObject({
      paidAt: PAID_AT,
      periodStart: PAID_AT,
      periodEnd: PAID_PERIOD_END,
    });
  });

  it("is the status read's when no message told of the success", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand);

    payInvoice(paid.invoice, PAID_AT);
    await record(paid);

    expect(await readPaymentRow(stand)).toMatchObject({ paidAt: PAID_AT, periodStart: PAID_AT });
  });

  it("is the earliest of the successes that were told, in whatever order they came", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand);

    for (const minutes of [10, 0, 5]) {
      payInvoice(paid.invoice, minutesAfterPayment(minutes));
      await storeMessage(stand, paid.invoice, NOW);
    }

    payInvoice(paid.invoice, REPORTED_LATER_AT);
    await record(paid);

    expect(await readPaymentRow(stand)).toMatchObject({
      paidAt: PAID_AT,
      periodStart: PAID_AT,
      periodEnd: PAID_PERIOD_END,
    });
  });

  it("is not moved by a signed success of another invoice with the same reference", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand);
    const foreign = stand.payment.addInvoice(paid.invoice.input);

    payInvoice(foreign, PAID_AT);
    await storeMessage(stand, foreign, NOW);
    await listEventsOf(ids, foreign);
    payInvoice(paid.invoice, REPORTED_LATER_AT);
    await record(paid);

    expect(await readPaymentRow(stand)).toMatchObject({
      paidAt: REPORTED_LATER_AT,
      periodStart: REPORTED_LATER_AT,
      periodEnd: REPORTED_LATER_PERIOD_END,
    });
  });

  it("is now when Monobank names a future one", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand);

    payInvoice(paid.invoice, REPORTED_LATER_AT);
    await record(paid, PAID_AT);

    expect(await readPaymentRow(stand)).toMatchObject({
      paidAt: PAID_AT,
      periodStart: PAID_AT,
      periodEnd: PAID_PERIOD_END,
    });
  });
});

describe("the instant of a payment first seen after a refund", () => {
  const createEarlierInvoice = async (stand: PurchaseStand): Promise<InvoicedPurchase> => {
    const paid = await createInvoicedPurchase(stand);

    paid.invoice.facts = { ...paid.invoice.facts, createdAt: PAID_AT };

    return paid;
  };

  it("is the invoice's creation when it came back in part", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createEarlierInvoice(stand);

    refundInvoice(paid.invoice, REPORTED_LATER_AT, 40_000);
    await record(paid);

    expect(await readPaymentRow(stand)).toMatchObject({
      paidAt: PAID_AT,
      periodStart: PAID_AT,
      periodEnd: PAID_PERIOD_END,
    });
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      currentPeriodEnd: PAID_PERIOD_END,
    });
  });

  it("is the invoice's creation when a message told that it came back in part", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createEarlierInvoice(stand);

    refundInvoice(paid.invoice, REPORTED_LATER_AT, 40_000);
    await storeMessage(stand, paid.invoice, NOW);
    await record(paid);

    expect(await readPaymentRow(stand)).toMatchObject({
      paidAt: PAID_AT,
      periodStart: PAID_AT,
      periodEnd: PAID_PERIOD_END,
    });
  });

  it("is the invoice's creation when it came back in full", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createEarlierInvoice(stand);

    refundInvoice(paid.invoice, REPORTED_LATER_AT);
    await record(paid);

    expect(await readPaymentRow(stand)).toMatchObject({
      paidAt: PAID_AT,
      periodStart: null,
      periodEnd: null,
    });
  });
});

describe("the instant of a refund", () => {
  it.each([
    ["in full", undefined],
    ["in part", 40_000],
  ])("is now when Monobank names a future one: %s", async (_name, returnedCents) => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand);

    payInvoice(paid.invoice, PAID_AT);
    await record(paid);
    refundInvoice(paid.invoice, minutesAfterPayment(31), returnedCents);
    await record(paid);

    expect((await listTransactions(stand.buyer.id)).at(-1)).toMatchObject({
      kind: "REFUND",
      paidAt: NOW,
    });
  });
});
