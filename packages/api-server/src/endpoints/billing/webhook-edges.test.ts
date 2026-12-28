import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import {
  createInvoicedPurchase,
  listEventsOf,
  listTransactions,
  PAID_AT,
  readSubscriptionTo,
  storedCardOf,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  openPage,
} from "../../test/purchase-stand";
import { listPurchases, readPurchase } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const RECEIVED_AT = new Date(PAID_AT.getTime() + MS_PER_MINUTE);

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

describe("an expired message of another invoice that names our purchase", () => {
  it("leaves our open purchase open", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase, invoice } = await createInvoicedPurchase(stand);
    const foreign = stand.payment.addInvoice(invoice.input);

    await stand.webhook.receive(stand.payment.tell(foreign, { told: { status: "EXPIRED" } }));

    expect(await listEventsOf(ids, foreign)).toHaveLength(1);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "OPEN" });
  });
});

describe("a start over an open invoice that is paid with another amount", () => {
  it("is refused, grants nothing and is reported once", async () => {
    const stand = await createPurchaseStand(ids);
    const { invoice, purchase } = await openPage(stand);
    const { reports } = observeBilling();

    payInvoice(invoice, PAID_AT);
    invoice.facts = { ...invoice.facts, amountCents: 1 };

    expect(
      await outcomeOf(
        stand.api.start(stand.buyer.id, { priceId: stand.onSale.price.id, autoRenew: false }),
      ),
    ).toMatchObject({ kind: "refused", code: "PAYMENT_PROCESSING" });
    expect(reports).toHaveLength(1);
    expect(await listPurchases(stand.buyer.id)).toEqual([purchase]);
    expect(await listTransactions(stand.buyer.id)).toEqual([]);
  });
});

describe("a declined message that comes after the life of the page", () => {
  it("applies the payment that a later try of the buyer made", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase, invoice } = await createInvoicedPurchase(stand);

    invoice.status = "FAILED";

    const declined = stand.payment.tell(invoice);

    payInvoice(invoice, PAID_AT);
    stand.clock.advance(2 * MS_PER_HOUR);
    await stand.webhook.receive(declined);

    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "PAID" });
  });
});

describe("the card of an earlier purchase", () => {
  it("does not fill a row that a later purchase renews without a card", async () => {
    const stand = await createPurchaseStand(ids);
    const { buyer, onSale, payment, webhook } = stand;
    const first = await createInvoicedPurchase(stand, { autoRenew: true });

    payInvoice(first.invoice, PAID_AT, storedCardOf(buyer.id));
    stand.clock.set(PAID_AT);
    await webhook.receive(payment.tell(first.invoice));

    const row = await readSubscriptionTo(buyer.id, onSale);

    await createBillingSubscriptionApi({ now: stand.clock.now }).cancel(buyer.id, row?.id ?? "");
    stand.clock.set(RECEIVED_AT);

    const second = await createInvoicedPurchase(stand, { autoRenew: true });

    payInvoice(second.invoice, RECEIVED_AT);
    await webhook.receive(payment.tell(second.invoice));
    await webhook.receive(payment.tell(first.invoice, { told: { modifiedAt: RECEIVED_AT } }));

    expect(await readSubscriptionTo(buyer.id, onSale)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      cardToken: null,
    });
  });
});
