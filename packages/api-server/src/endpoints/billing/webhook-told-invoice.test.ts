import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { countCharges, listRenewals, renew } from "../../test/billing-run-fixtures";
import { cleanupRaw } from "../../test/helpers";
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

describe("the invoice id a message tells of a charge that holds none", () => {
  it("is stored when the message says that the money went back", async () => {
    const { stand } = await createSubscriber(ids);
    const { purchase, invoice } = await createInvoicedRenewal(stand, { isRefStored: false });

    invoice.status = "REFUNDED";
    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await readPurchase(purchase.id)).toMatchObject({ providerRef: invoice.providerRef });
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
