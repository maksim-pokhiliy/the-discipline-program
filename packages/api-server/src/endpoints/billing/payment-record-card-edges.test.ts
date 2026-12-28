import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import type { StoredCard } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { invoiceStateOf, payInvoice } from "../../test/fake-payment";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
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

import { decryptCardToken } from "./card-token-cipher";
import { recordPayment } from "./payment-record";

const LATER_CARD_TOKEN = "synthetic-card-token-02";
const NOW = new Date(PAID_AT.getTime() + MS_PER_MINUTE);
const LATER_PAID_AT = new Date(PAID_AT.getTime() + 30 * MS_PER_SECOND);

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const recordWith = async (
  { purchase, invoice }: InvoicedPurchase,
  storedCard: StoredCard | null,
  paidAt: Date,
): Promise<void> => {
  payInvoice(invoice, paidAt, storedCard);
  await recordPayment({ purchaseId: purchase.id, state: invoiceStateOf(invoice), now: NOW });
};

const readRow = ({ buyer, onSale }: PurchaseStand) => readSubscriptionTo(buyer.id, onSale);

describe("a card that comes after two payments written down in the other order", () => {
  it("fills the row by the payment that was paid last, not by the one written last", async () => {
    const stand = await createPurchaseStand(ids);
    const older = await createInvoicedPurchase(stand, { autoRenew: true });
    const latest = await createInvoicedPurchase(stand, { autoRenew: true });

    await recordWith(latest, null, LATER_PAID_AT);
    await recordWith(older, null, PAID_AT);
    await recordWith(older, storedCardOf(stand.buyer.id), PAID_AT);

    expect(await readRow(stand)).toMatchObject({ autoRenew: true, cardToken: null });

    await recordWith(latest, storedCardOf(stand.buyer.id, LATER_CARD_TOKEN), LATER_PAID_AT);

    const cardToken = (await readRow(stand))?.cardToken ?? "";

    expect(cardToken).not.toBe("");
    expect(decryptCardToken(cardToken, stand.buyer.id)).toBe(LATER_CARD_TOKEN);
  });
});

describe("an auto-renewing payment without a card, over a cancelled row", () => {
  it.each([
    ["is no missing card when the cancel came at the payment", 0, 0],
    ["is no missing card when the cancel came a millisecond after it", 1, 0],
    ["is a missing card when the cancel came a millisecond before it", -1, 1],
  ])("%s", async (_name, delayMs, warnings) => {
    const stand = await createPurchaseStand(ids);

    await createPaidSubscription(stand.buyer.id, stand.onSale, {
      status: "CANCELED",
      autoRenew: true,
      canceledAt: new Date(PAID_AT.getTime() + delayMs),
      currentPeriodStart: new Date(PAID_AT.getTime() - 18 * MS_PER_DAY),
      currentPeriodEnd: new Date(PAID_AT.getTime() + 10 * MS_PER_DAY),
    });

    const paid = await createInvoicedPurchase(stand, { autoRenew: true });
    const { linesOf } = observeBilling();

    await recordWith(paid, { ...storedCardOf(stand.buyer.id), status: "PENDING" }, PAID_AT);

    expect(linesOf("billing.payment.card_missing")).toHaveLength(warnings);
    expect((await readRow(stand))?.cardToken).toBeNull();
  });
});
