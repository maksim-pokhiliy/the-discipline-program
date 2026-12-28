import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PurchaseStatus } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { countCharges, listRenewals, renew } from "../../test/billing-run-fixtures";
import { cleanupRaw } from "../../test/helpers";
import { createInvoicedPurchase, listEventsOf } from "../../test/payment-fixtures";
import {
  createInvoicedRenewal,
  createRenewalRecord,
  createSubscriber,
} from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const STATUSES: PurchaseStatus[] = [
  "AWAITING_PAYMENT",
  "PROCESSING",
  "HELD",
  "FAILED",
  "EXPIRED",
  "SUCCEEDED",
  "REFUNDED",
];

describe("the invoice id a message tells of a charge that holds none", () => {
  it.each(STATUSES)("is stored when the message says %s", async (status) => {
    const { stand } = await createSubscriber(ids);
    const { purchase, invoice } = await createInvoicedRenewal(stand, { isRefStored: false });

    invoice.status = status;
    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await readPurchase(purchase.id)).toMatchObject({ providerRef: invoice.providerRef });
  });

  it("changes nothing else of the record when the payment is still processed", async () => {
    const { stand } = await createSubscriber(ids);
    const { purchase, invoice } = await createInvoicedRenewal(stand, { isRefStored: false });

    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await readPurchase(purchase.id)).toEqual({
      ...purchase,
      providerRef: invoice.providerRef,
      updatedAt: expect.any(Date),
    });
    expect(stand.payment.calls).toEqual([]);
    expect(await listEventsOf(ids, invoice)).toMatchObject([
      { processedAt: expect.any(Date), error: null },
    ]);
  });

  it("does not replace the id the record holds", async () => {
    const { stand } = await createSubscriber(ids);
    const { purchase, invoice } = await createInvoicedRenewal(stand);
    const foreign = stand.payment.addInvoice(invoice.input, "PROCESSING");

    await stand.webhook.receive(stand.payment.tell(foreign));

    expect(await readPurchase(purchase.id)).toEqual(purchase);
  });

  it("is not stored for a purchase", async () => {
    const { stand } = await createSubscriber(ids);
    const { purchase, invoice } = await createInvoicedPurchase(stand, {
      stage: "CLAIMED",
      providerRef: null,
    });

    await stand.webhook.receive(stand.payment.tell(invoice, { told: { status: "PROCESSING" } }));

    expect(await readPurchase(purchase.id)).toEqual(purchase);
  });

  it("does not fail the message when another record holds it", async () => {
    const { stand } = await createSubscriber(ids);
    const { invoice } = await createInvoicedRenewal(stand, { stage: "CLOSED" });
    const other = await createRenewalRecord(stand);

    await stand.webhook.receive(stand.payment.tell(invoice, { told: { reference: other.id } }));

    expect(await readPurchase(other.id)).toEqual(other);
    expect(
      await cleanupRaw.billingWebhookEvent.findMany({ where: { purchaseId: other.id } }),
    ).toMatchObject([{ processedAt: expect.any(Date), error: null }]);
    expect(observers.linesOf("billing.webhook.invoice_held_elsewhere")).toHaveLength(1);
  });

  it("is kept when the reply of the same charge comes after it", async () => {
    const { stand } = await createSubscriber(ids);

    stand.payment.hooks.onCharge = async (invoice) => {
      await stand.webhook.receive(stand.payment.tell(invoice));
      invoice.status = "PROCESSING";
    };

    expect(await renew(stand)).toEqual({ kind: "UNANSWERED" });
    expect(countCharges(stand)).toBe(1);
    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLAIMED", providerRef: stand.payment.invoices.at(-1)?.providerRef },
    ]);
  });
});
