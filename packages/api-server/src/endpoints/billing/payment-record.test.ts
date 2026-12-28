import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { invoiceStateOf, payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  CARD_TOKEN,
  createInvoicedPurchase,
  type InvoicedPurchase,
  listTransactions,
  PAID_AT,
  PAID_PERIOD_END,
  readSubscriptionTo,
  storedCardOf,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { readPurchase } from "../../test/storefront-fixtures";

import { decryptCardToken } from "./card-token-cipher";
import { recordPayment } from "./payment-record";

const NOW = new Date(PAID_AT.getTime() + MS_PER_MINUTE);
const PARALLEL_DELIVERIES = 10;

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const record = ({ purchase, invoice }: InvoicedPurchase) =>
  recordPayment({ purchaseId: purchase.id, state: invoiceStateOf(invoice), now: NOW });

const payOneOff = async (stand: PurchaseStand): Promise<InvoicedPurchase> => {
  const invoiced = await createInvoicedPurchase(stand);

  payInvoice(invoiced.invoice, PAID_AT);

  return invoiced;
};

const payRenewing = async (stand: PurchaseStand): Promise<InvoicedPurchase> => {
  const invoiced = await createInvoicedPurchase(stand, { autoRenew: true });

  payInvoice(invoiced.invoice, PAID_AT, storedCardOf(stand.buyer.id));

  return invoiced;
};

describe("a first payment", () => {
  it.each([
    ["one-off", payOneOff, "ONE_OFF"],
    ["auto-renewing", payRenewing, "INITIAL"],
  ] as const)("of a purchase, %s, is written down as one transaction", async (_name, pay, kind) => {
    const stand = await createPurchaseStand(ids);
    const paid = await pay(stand);

    await record(paid);

    const subscription = await readSubscriptionTo(stand.buyer.id, stand.onSale);
    const transactions = await listTransactions(stand.buyer.id);

    expect(transactions).toMatchObject([
      {
        subscriptionId: subscription?.id,
        provider: "MONOBANK",
        kind,
        amountCents: paid.purchase.amountCents,
        currency: "UAH",
        status: "SUCCEEDED",
        providerTxId: paid.invoice.providerRef,
        idempotencyKey: `monobank:${paid.invoice.providerRef}:payment`,
        paidAt: PAID_AT,
        periodStart: PAID_AT,
        periodEnd: PAID_PERIOD_END,
      },
    ]);
  });

  it.each([
    ["one-off", payOneOff, false],
    ["auto-renewing", payRenewing, true],
  ] as const)("of a purchase, %s, opens the subscription", async (_name, pay, autoRenew) => {
    const stand = await createPurchaseStand(ids);

    await record(await pay(stand));

    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      provider: "MONOBANK",
      priceId: stand.onSale.price.id,
      status: "ACTIVE",
      autoRenew,
      currentPeriodStart: PAID_AT,
      currentPeriodEnd: PAID_PERIOD_END,
      graceEndsAt: null,
      canceledAt: null,
      endedAt: null,
    });
  });

  it("marks the purchase as paid and leaves its delivery open", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await payOneOff(stand);

    await record(paid);

    expect(await readPurchase(paid.purchase.id)).toMatchObject({
      stage: "PAID",
      deliveredAt: null,
    });
  });

  it("keeps the card encrypted for this athlete only", async () => {
    const stand = await createPurchaseStand(ids);

    await record(await payRenewing(stand));

    const cardToken = (await readSubscriptionTo(stand.buyer.id, stand.onSale))?.cardToken ?? "";

    expect(cardToken).not.toBe("");
    expect(cardToken).not.toContain(CARD_TOKEN);
    expect(decryptCardToken(cardToken, stand.buyer.id)).toBe(CARD_TOKEN);
    expect(() => decryptCardToken(cardToken, "another-athlete")).toThrow();
  });
});

describe("a payment told again", () => {
  it("is one transaction and one period", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await payOneOff(stand);

    await record(paid);
    await record(paid);

    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      currentPeriodStart: PAID_AT,
      currentPeriodEnd: PAID_PERIOD_END,
    });
  });

  it("ten times at once is one transaction and one period", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await payRenewing(stand);

    await Promise.all(Array.from({ length: PARALLEL_DELIVERIES }, () => record(paid)));

    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      currentPeriodStart: PAID_AT,
      currentPeriodEnd: PAID_PERIOD_END,
    });
  });
});

describe("a payment on a purchase that was given up", () => {
  it("is applied when the purchase was closed", async () => {
    const stand = await createPurchaseStand(ids);
    const closed = await createInvoicedPurchase(stand, { stage: "CLOSED" });

    payInvoice(closed.invoice, PAID_AT);
    await record(closed);

    expect(await readPurchase(closed.purchase.id)).toMatchObject({ stage: "PAID" });
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      status: "ACTIVE",
      currentPeriodEnd: PAID_PERIOD_END,
    });
  });

  it("is applied when the purchase was never confirmed, which then holds its invoice", async () => {
    const stand = await createPurchaseStand(ids);
    const unconfirmed = await createInvoicedPurchase(stand, { stage: "UNCONFIRMED" });

    expect(unconfirmed.purchase.providerRef).toBeNull();

    payInvoice(unconfirmed.invoice, PAID_AT);
    await record(unconfirmed);

    expect(await readPurchase(unconfirmed.purchase.id)).toMatchObject({
      stage: "PAID",
      providerRef: unconfirmed.invoice.providerRef,
    });
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      status: "ACTIVE",
      currentPeriodEnd: PAID_PERIOD_END,
    });
  });
});

describe("the length of the paid period", () => {
  it("is the purchase's when the price was edited since", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await payOneOff(stand);

    await cleanupRaw.price.update({
      where: { id: stand.onSale.price.id },
      data: { periodCount: 1, periodUnit: "DAY", amountCents: 1 },
    });
    await record(paid);

    expect(await listTransactions(stand.buyer.id)).toMatchObject([
      {
        amountCents: paid.purchase.amountCents,
        periodStart: PAID_AT,
        periodEnd: PAID_PERIOD_END,
      },
    ]);
  });
});

describe("a payment on an invoice that is not the purchase's own", () => {
  it("is refused, writes nothing and leaves the own one to be applied", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase, invoice } = await payOneOff(stand);
    const foreign = stand.payment.addInvoice(invoice.input);

    payInvoice(foreign, PAID_AT);

    await expect(record({ purchase, invoice: foreign })).rejects.toThrow();
    expect(await listTransactions(stand.buyer.id)).toEqual([]);
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toBeNull();
    expect(await readPurchase(purchase.id)).toEqual(purchase);

    await record({ purchase, invoice });

    expect(await listTransactions(stand.buyer.id)).toMatchObject([
      { providerTxId: invoice.providerRef },
    ]);
  });
});
