import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice, refundInvoice } from "../../test/fake-payment";
import {
  createInvoicedPurchase,
  listEventsOf,
  listTransactions,
  PAID_AT,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, openPage } from "../../test/purchase-stand";
import { listPurchases, readPurchase } from "../../test/storefront-fixtures";

const REFUNDED_AT = new Date(PAID_AT.getTime() + MS_PER_MINUTE);
const RECEIVED_AT = new Date(REFUNDED_AT.getTime() + MS_PER_MINUTE);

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

describe("a refund that our status read does not show yet", () => {
  it("is not finished by a repeated success and is applied once it shows", async () => {
    const stand = await createPurchaseStand(ids);
    const { invoice } = await createInvoicedPurchase(stand);

    payInvoice(invoice, PAID_AT);
    stand.clock.set(RECEIVED_AT);

    const success = stand.payment.tell(invoice);
    const reversed = stand.payment.tell(invoice, {
      told: { status: "REFUNDED", modifiedAt: REFUNDED_AT },
    });

    expect(await outcomeOf(stand.webhook.receive(reversed))).toMatchObject({ statusCode: 502 });
    await stand.webhook.receive(success);

    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    expect(
      (await listEventsOf(ids, invoice)).filter(({ processedAt }) => processedAt === null),
    ).toMatchObject([{ error: "NOT_CONFIRMED" }]);

    refundInvoice(invoice, REFUNDED_AT);
    await stand.webhook.receive(reversed);

    expect(await listTransactions(stand.buyer.id)).toMatchObject([
      { kind: "ONE_OFF" },
      { kind: "REFUND" },
    ]);
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      status: "EXPIRED",
    });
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
