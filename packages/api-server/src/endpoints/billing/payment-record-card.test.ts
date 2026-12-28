import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import type { StoredCard } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling, textOf } from "../../test/billing-observers";
import { invoiceStateOf, payInvoice, refundInvoice } from "../../test/fake-payment";
import {
  CARD_TOKEN,
  createInvoicedPurchase,
  type InvoicedPurchase,
  listTransactions,
  PAID_AT,
  readSubscriptionTo,
  storedCardOf,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_MINUTE,
  MS_PER_SECOND,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { createPaidSubscription } from "../../test/storefront-fixtures";

import { decryptCardToken, encryptCardToken } from "./card-token-cipher";
import { recordPayment } from "./payment-record";
import { createBillingSubscriptionApi } from "./subscription";

const LATER_CARD_TOKEN = "synthetic-card-token-02";
const CARD_MISSING = "billing.payment.card_missing";
const NOW = new Date(PAID_AT.getTime() + MS_PER_MINUTE);
const LATER_PAID_AT = new Date(PAID_AT.getTime() + 30 * MS_PER_SECOND);

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const unsettledCardOf = (walletId: string, status: "PENDING" | "FAILED"): StoredCard => ({
  status,
  walletId,
  cardToken: CARD_TOKEN,
  maskedPan: null,
  paymentSystem: null,
});

const NO_STORED_CARD: [name: string, cardOf: (walletId: string) => StoredCard | null][] = [
  ["pending", (walletId) => unsettledCardOf(walletId, "PENDING")],
  ["failed", (walletId) => unsettledCardOf(walletId, "FAILED")],
  ["absent", () => null],
];

const recordWith = async (
  { purchase, invoice }: InvoicedPurchase,
  storedCard: StoredCard | null,
  paidAt = PAID_AT,
): Promise<void> => {
  payInvoice(invoice, paidAt, storedCard);
  await recordPayment({ purchaseId: purchase.id, state: invoiceStateOf(invoice), now: NOW });
};

const encryptedCardOf = (userId: string): string => encryptCardToken(CARD_TOKEN, userId);

const createRenewingRow = ({ buyer, onSale }: PurchaseStand, cardToken: string | null) =>
  createPaidSubscription(buyer.id, onSale, {
    autoRenew: true,
    currentPeriodStart: new Date(PAID_AT.getTime() - 18 * MS_PER_DAY),
    currentPeriodEnd: new Date(PAID_AT.getTime() + 10 * MS_PER_DAY),
    cardToken,
  });

const readRow = ({ buyer, onSale }: PurchaseStand) => readSubscriptionTo(buyer.id, onSale);

describe("an auto-renewing payment whose card did not come", () => {
  it.each(NO_STORED_CARD)("renews without a card when it is %s", async (_name, cardOf) => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand, { autoRenew: true });

    await recordWith(paid, cardOf(stand.buyer.id));

    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      cardToken: null,
    });
  });

  it.each(NO_STORED_CARD)("is told in the log when it is %s", async (_name, cardOf) => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand, { autoRenew: true });
    const { lines, linesOf } = observeBilling();

    await recordWith(paid, cardOf(stand.buyer.id));

    expect(linesOf(CARD_MISSING)).toHaveLength(1);
    expect(textOf(lines)).not.toContain(CARD_TOKEN);
  });
});

describe("a payment that needs no such warning", () => {
  it.each([
    ["an auto-renewing one with a stored card", true],
    ["a one-off one", false],
  ])("%s", async (_name, autoRenew) => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand, { autoRenew });
    const { linesOf } = observeBilling();

    await recordWith(paid, autoRenew ? storedCardOf(stand.buyer.id) : null);

    expect(linesOf(CARD_MISSING)).toEqual([]);
  });
});

describe("an auto-renewing payment over a renewing row that holds a card", () => {
  it.each(NO_STORED_CARD)(
    "is no missing card in the log when the new one is %s",
    async (_name, cardOf) => {
      const stand = await createPurchaseStand(ids);
      const { cardToken } = await createRenewingRow(stand, encryptedCardOf(stand.buyer.id));
      const paid = await createInvoicedPurchase(stand, { autoRenew: true });
      const { linesOf } = observeBilling();

      await recordWith(paid, cardOf(stand.buyer.id));

      expect(linesOf(CARD_MISSING)).toEqual([]);
      expect(await readRow(stand)).toMatchObject({ autoRenew: true, cardToken });
    },
  );
});

describe("the card of a one-off payment", () => {
  it("is not kept on the row it opens", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand);

    await recordWith(paid, storedCardOf(stand.buyer.id));

    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      autoRenew: false,
      cardToken: null,
    });
  });

  it.each([
    ["the card it holds", encryptedCardOf],
    ["no card when it holds none", () => null],
  ])("leaves a renewing row %s", async (_name, cardOf) => {
    const stand = await createPurchaseStand(ids);
    const { cardToken } = await createRenewingRow(stand, cardOf(stand.buyer.id));
    const paid = await createInvoicedPurchase(stand);

    await recordWith(paid, storedCardOf(stand.buyer.id, LATER_CARD_TOKEN));

    expect(await readRow(stand)).toMatchObject({ autoRenew: true, cardToken });
    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
  });
});

describe("a card that is stored after its payment", () => {
  it("fills the row by the latest payment only", async () => {
    const stand = await createPurchaseStand(ids);
    const older = await createInvoicedPurchase(stand, { autoRenew: true });
    const latest = await createInvoicedPurchase(stand, { autoRenew: true });

    await recordWith(older, null);
    await recordWith(latest, null, LATER_PAID_AT);
    await recordWith(older, storedCardOf(stand.buyer.id));

    expect(await readRow(stand)).toMatchObject({ autoRenew: true, cardToken: null });

    await recordWith(latest, storedCardOf(stand.buyer.id, LATER_CARD_TOKEN), LATER_PAID_AT);

    const cardToken = (await readRow(stand))?.cardToken ?? "";

    expect(cardToken).not.toBe("");
    expect(decryptCardToken(cardToken, stand.buyer.id)).toBe(LATER_CARD_TOKEN);
  });

  it("fills a renewing row that holds none", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand, { autoRenew: true });

    await recordWith(paid, unsettledCardOf(stand.buyer.id, "PENDING"));
    await recordWith(paid, storedCardOf(stand.buyer.id));

    const cardToken = (await readRow(stand))?.cardToken ?? "";

    expect(cardToken).not.toBe("");
    expect(decryptCardToken(cardToken, stand.buyer.id)).toBe(CARD_TOKEN);
  });

  it("does not come back after a cancel", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand, { autoRenew: true });

    await recordWith(paid, null);

    const row = await readRow(stand);

    await createBillingSubscriptionApi({ now: () => NOW }).cancel(stand.buyer.id, row?.id ?? "");
    await recordWith(paid, storedCardOf(stand.buyer.id));

    expect(await readRow(stand)).toMatchObject({ status: "CANCELED", cardToken: null });
  });

  it("is not kept on a one-off row", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand);

    await recordWith(paid, null);
    await recordWith(paid, storedCardOf(stand.buyer.id));

    expect(await readRow(stand)).toMatchObject({ autoRenew: false, cardToken: null });
  });

  it("does not replace a card that is already there", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand, { autoRenew: true });

    await recordWith(paid, storedCardOf(stand.buyer.id));

    const before = await readRow(stand);

    await recordWith(paid, storedCardOf(stand.buyer.id, LATER_CARD_TOKEN));

    expect(before?.cardToken).toEqual(expect.any(String));
    expect((await readRow(stand))?.cardToken).toBe(before?.cardToken);
  });
});

describe("the card of a purchase that came back in full", () => {
  const refundWithACard = async (
    { buyer }: PurchaseStand,
    { purchase, invoice }: InvoicedPurchase,
  ): Promise<void> => {
    refundInvoice(invoice, NOW);
    invoice.facts = { ...invoice.facts, storedCard: storedCardOf(buyer.id) };
    await recordPayment({ purchaseId: purchase.id, state: invoiceStateOf(invoice), now: NOW });
  };

  it("does not come back with its refund, told twice", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand, { autoRenew: true });

    await recordWith(paid, storedCardOf(stand.buyer.id));
    await refundWithACard(stand, paid);
    await refundWithACard(stand, paid);

    expect(await readRow(stand)).toMatchObject({ autoRenew: false, cardToken: null });
  });

  it("does not come to a renewing row when the payment is first seen with its refund", async () => {
    const stand = await createPurchaseStand(ids);

    await createRenewingRow(stand, null);
    await refundWithACard(stand, await createInvoicedPurchase(stand, { autoRenew: true }));

    expect(await readRow(stand)).toMatchObject({ autoRenew: false, cardToken: null });
  });

  it("does not come to the row that a later purchase renews", async () => {
    const stand = await createPurchaseStand(ids);
    const returned = await createInvoicedPurchase(stand, { autoRenew: true });
    const later = await createInvoicedPurchase(stand, { autoRenew: true });

    await recordWith(returned, null);
    await refundWithACard(stand, returned);
    await recordWith(later, null, NOW);
    await refundWithACard(stand, returned);

    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      cardToken: null,
    });
  });
});
