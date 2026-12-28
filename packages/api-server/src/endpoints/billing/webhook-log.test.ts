import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling, textOf } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice, refundInvoice } from "../../test/fake-payment";
import {
  CARD_TOKEN,
  createInvoicedPurchase,
  listEventsOf,
  listTransactions,
  PAID_AT,
  readSubscriptionTo,
  storedCardOf,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE } from "../../test/purchase-stand";

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createCardPayment = async () => {
  const stand = await createPurchaseStand(ids);
  const paid = await createInvoicedPurchase(stand, { autoRenew: true });

  payInvoice(paid.invoice, PAID_AT, storedCardOf(stand.buyer.id));
  stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));

  return { stand, paid };
};

describe("what a payment with a card tells the log and the monitoring", () => {
  it("names each step and never the card token or the signature", async () => {
    const { stand, paid } = await createCardPayment();
    const { lines, reports, linesOf } = observeBilling();
    const success = stand.payment.tell(paid.invoice);

    stand.payment.hooks.beforeFetch = async (_invoice, index) => {
      if (index === 0) {
        throw new TimeoutError("monobank did not answer in time");
      }
    };
    await outcomeOf(stand.webhook.receive(success));
    await stand.webhook.receive(success);
    refundInvoice(paid.invoice, stand.clock.now());

    const reversed = stand.payment.tell(paid.invoice);

    await stand.webhook.receive(reversed);

    const everything = textOf([lines, reports]);

    for (const step of [
      "billing.webhook.recorded",
      "billing.payment.applied",
      "billing.purchase.delivered",
      "billing.payment.refunded",
    ]) {
      expect(linesOf(step), step).not.toEqual([]);
    }

    for (const secret of [CARD_TOKEN, success.signature, reversed.signature]) {
      expect(everything).not.toContain(secret);
    }
  });

  it("leaves no card token in the stored payment, message and subscription", async () => {
    const { stand, paid } = await createCardPayment();

    await stand.webhook.receive(stand.payment.tell(paid.invoice));

    const transactions = await listTransactions(stand.buyer.id);

    expect(transactions).toHaveLength(1);
    expect(
      textOf([
        transactions,
        await listEventsOf(ids, paid.invoice),
        await readSubscriptionTo(stand.buyer.id, stand.onSale),
      ]),
    ).not.toContain(CARD_TOKEN);
  });
});
