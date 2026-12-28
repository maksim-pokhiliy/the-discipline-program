import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listEventsOf,
  listTransactions,
} from "../../test/payment-fixtures";
import { createPurchaseStand, endOfLifeOf, type PurchaseStand } from "../../test/purchase-stand";
import { readPurchase } from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createOutlivedPage = async (): Promise<{ stand: PurchaseStand; open: InvoicedPurchase }> => {
  const stand = await createPurchaseStand(ids);
  const open = await createInvoicedPurchase(stand);

  stand.clock.set(endOfLifeOf(open.purchase));

  return { stand, open };
};

describe("a declined message after the end of the page's life", () => {
  it("of a foreign invoice is finished without a read, a report or an error", async () => {
    const { stand, open } = await createOutlivedPage();
    const foreign = stand.payment.addInvoice(open.invoice.input);
    const { reports } = observeBilling();

    foreign.status = "FAILED";
    await stand.webhook.receive(stand.payment.tell(foreign));

    expect(await listEventsOf(ids, foreign)).toMatchObject([
      { processedAt: expect.any(Date), error: null },
    ]);
    expect(stand.payment.calls).toEqual([]);
    expect(reports).toEqual([]);
    expect(await readPurchase(open.purchase.id)).toEqual(open.purchase);
  });

  it("keeps the mismatch that its status read shows", async () => {
    const { stand, open } = await createOutlivedPage();
    const { invoice } = open;

    invoice.status = "FAILED";

    const message = stand.payment.tell(invoice);

    invoice.facts = { ...invoice.facts, amountCents: invoice.input.amountCents + 1 };
    await stand.webhook.receive(message);

    expect(await listEventsOf(ids, invoice)).toMatchObject([
      { processedAt: expect.any(Date), error: "INVOICE_MISMATCH" },
    ]);
    expect(await listTransactions(stand.buyer.id)).toEqual([]);
  });
});
