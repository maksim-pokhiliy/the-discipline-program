import { afterAll, describe, expect, it } from "vitest";

import type { PurchaseState, StoredCard } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type LedgerInvoice, payInvoice } from "../../test/fake-payment";
import {
  CARD_TOKEN,
  createInvoicedPurchase,
  listEventsOf,
  PAID_AT,
  storedCardOf,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";

import { recordWebhookEvent } from "./webhook-ledger";

const NOW = new Date(PAID_AT.getTime() + MS_PER_MINUTE);
const REDACTED = "[REDACTED]";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const unsettled = (card: StoredCard, status: "PENDING" | "FAILED"): StoredCard => ({
  ...card,
  status,
});

const createPaidInvoice = async (stand: PurchaseStand) => {
  const paid = await createInvoicedPurchase(stand, { autoRenew: true });

  payInvoice(paid.invoice, PAID_AT, storedCardOf(stand.buyer.id));

  return paid;
};

const store = (
  { payment }: PurchaseStand,
  invoice: LedgerInvoice,
  told: Partial<PurchaseState> = {},
) => {
  const { rawBody } = payment.tell(invoice, { told });

  return recordWebhookEvent({ rawBody, state: payment.port.parseWebhook(rawBody), now: NOW });
};

const DIFFERENCES: [name: string, tell: (walletId: string) => Partial<PurchaseState>][] = [
  ["status", () => ({ status: "PROCESSING" })],
  ["date", () => ({ modifiedAt: new Date(PAID_AT.getTime() + 1_000) })],
  ["returned sum", () => ({ returnedCents: 40_000 })],
  ["card's status", (walletId) => ({ storedCard: unsettled(storedCardOf(walletId), "PENDING") })],
  ["lack of a card", () => ({ storedCard: null })],
];

describe("a stored message", () => {
  it("is one event for the same body under two signatures", async () => {
    const stand = await createPurchaseStand(ids);
    const { invoice } = await createInvoicedPurchase(stand);
    const first = stand.payment.tell(invoice);
    const second = stand.payment.tell(invoice);

    await stand.webhook.receive(first);
    await stand.webhook.receive(second);

    expect(second.rawBody).toBe(first.rawBody);
    expect(second.signature).not.toBe(first.signature);
    expect(await listEventsOf(ids, invoice)).toHaveLength(1);
  });

  it.each(DIFFERENCES)("is another event when the body differs in its %s", async (_name, tell) => {
    const stand = await createPurchaseStand(ids);
    const { invoice } = await createPaidInvoice(stand);
    const { id: firstId } = await store(stand, invoice);
    const { id: secondId } = await store(stand, invoice, tell(stand.buyer.id));

    expect(secondId).not.toBe(firstId);
    expect(await listEventsOf(ids, invoice)).toHaveLength(2);
  });

  it("belongs to the purchase its reference names", async () => {
    const stand = await createPurchaseStand(ids);
    const { invoice, purchase } = await createPaidInvoice(stand);

    expect(await store(stand, invoice)).toMatchObject({
      purchaseId: purchase.id,
      isProcessed: false,
    });
    expect(await listEventsOf(ids, invoice)).toMatchObject([
      { provider: "MONOBANK", purchaseId: purchase.id, processedAt: null },
    ]);
  });

  it("belongs to no purchase when we hold none by its reference", async () => {
    const stand = await createPurchaseStand(ids);
    const { invoice } = await createPaidInvoice(stand);

    await store(stand, invoice, { reference: "clz00000000000000000pur9" });

    expect(await listEventsOf(ids, invoice)).toMatchObject([{ purchaseId: null }]);
  });
});

describe("the payload of a stored message", () => {
  it("holds a marker for the card token wherever it stood, and the rest of the body", async () => {
    const stand = await createPurchaseStand(ids);
    const { invoice } = await createPaidInvoice(stand);
    const message = stand.payment.tell(invoice, {
      told: { status: "PROCESSING", returnedCents: null },
      extra: {
        cardToken: CARD_TOKEN,
        attempts: [{ order: 1, wallet: { cardToken: "synthetic-card-token-02", bank: null } }],
      },
    });

    await stand.webhook.receive(message);

    const [event] = await listEventsOf(ids, invoice);

    expect(event?.payload).toEqual({
      ...JSON.parse(message.rawBody),
      cardToken: REDACTED,
      walletData: { status: "created", walletId: stand.buyer.id, cardToken: REDACTED },
      attempts: [{ order: 1, wallet: { cardToken: REDACTED, bank: null } }],
    });
  });
});
