import { afterEach, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { countCharges, listRenewals, payCharges, runOf } from "../../test/billing-run-fixtures";
import { outcomeOf } from "../../test/concurrency";
import { type LedgerInvoice, payInvoice } from "../../test/fake-payment";
import { changePrice, createInGrace, endOfGraceOf, OWN_TERMS } from "../../test/grace-fixtures";
import {
  createInvoicedPurchase,
  listTransactions,
  storedCardOf,
} from "../../test/payment-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { after, type Subscriber } from "../../test/renewal-fixtures";
import { listPurchases, readSubscription } from "../../test/storefront-fixtures";

const TEN_MINUTES_MS = 10 * MS_PER_MINUTE;
const PAID_AFTER_THE_GRACE = new Date("2027-03-11T12:10:00.000Z");
const FOUR_WEEKS_LATER = new Date("2027-04-08T11:10:00.000Z");

const ids = createBillingFixtureIds();

afterEach(async () => {
  await cleanupBillingFixtures(ids);
});

const start = ({ api, buyer, onSale }: PurchaseStand, autoRenew: boolean) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew }));

const openedPage = async (stand: PurchaseStand, autoRenew: boolean): Promise<LedgerInvoice> => {
  const outcome = await start(stand, autoRenew);

  expect(outcome).toMatchObject({ kind: "answered", answer: { pageUrl: expect.any(String) } });

  return stand.payment.invoiceAt(outcome.kind === "answered" ? outcome.answer.pageUrl : null);
};

const payPage = async (
  { payment, webhook, clock, buyer }: PurchaseStand,
  invoice: LedgerInvoice,
  paidAt: Date,
): Promise<void> => {
  clock.set(paidAt);
  payInvoice(invoice, paidAt, invoice.input.storeCard === null ? null : storedCardOf(buyer.id));
  await webhook.receive(payment.tell(invoice));
};

const payInTheGrace = async (autoRenew: boolean): Promise<Subscriber> => {
  const subscriber = await createInGrace(ids);
  const { stand } = subscriber;
  const invoice = await openedPage(stand, autoRenew);

  await payPage(stand, invoice, after(stand.clock.now(), MS_PER_MINUTE));

  return subscriber;
};

const runAfterThePeriod = async ({ stand, subscription }: Subscriber): Promise<void> => {
  const { currentPeriodEnd } = await readSubscription(subscription.id);

  stand.clock.set(after(currentPeriodEnd, MS_PER_HOUR));
  payCharges(stand);
  await runOf(stand);
};

describe("a page that is open when a new card is asked for in the grace", () => {
  it("is closed for a new one when it was opened at today's price", async () => {
    const { stand } = await createInGrace(ids);
    const old = await createInvoicedPurchase(stand, { kind: "PAY_NOW" });

    stand.clock.advance(MS_PER_MINUTE);

    const invoice = await openedPage(stand, false);

    expect(invoice.pageUrl).not.toBe(old.invoice.pageUrl);
    expect(old.invoice.status).toBe("EXPIRED");
    expect((await listPurchases(stand.buyer.id)).slice(1)).toMatchObject([
      { id: old.purchase.id, stage: "CLOSED" },
      { ...OWN_TERMS, stage: "OPEN", pageUrl: invoice.pageUrl },
    ]);
  });

  it("is handed back when it holds his own terms", async () => {
    const { stand } = await createInGrace(ids);
    const old = await createInvoicedPurchase(stand, { ...OWN_TERMS, kind: "PAY_NOW" });

    const invoice = await openedPage(stand, false);

    expect(invoice.pageUrl).toBe(old.invoice.pageUrl);
    expect(stand.payment.countCalls("createPurchase")).toBe(0);
  });
});

describe("a page of the grace that is paid after it", () => {
  it("gives a period from the payment at the terms of the page", async () => {
    const subscriber = await createInGrace(ids);
    const { stand, subscription } = subscriber;

    await changePrice({ periodCount: 1, periodUnit: "MONTH" })(subscriber);
    stand.clock.set(after(endOfGraceOf(subscription), -TEN_MINUTES_MS));

    const invoice = await openedPage(stand, true);

    await payPage(stand, invoice, PAID_AFTER_THE_GRACE);

    expect(await readSubscription(subscription.id)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      currentPeriodStart: PAID_AFTER_THE_GRACE,
      currentPeriodEnd: FOUR_WEEKS_LATER,
    });
    expect(
      (await listTransactions(stand.buyer.id)).filter(
        ({ providerTxId }) => providerTxId === invoice.providerRef,
      ),
    ).toMatchObject([{ amountCents: OWN_TERMS.amountCents, periodEnd: FOUR_WEEKS_LATER }]);
  });
});

describe("the automatic charge after a new card in the grace", () => {
  it("has the same old terms after the auto-renewing form", async () => {
    const subscriber = await payInTheGrace(true);

    await runAfterThePeriod(subscriber);

    expect(await listRenewals(subscriber.stand)).toMatchObject([
      { ...OWN_TERMS, priceId: subscriber.stand.onSale.price.id, stage: "PAID" },
    ]);
  });

  it("does not come after the one-period form, which drops the card", async () => {
    const subscriber = await payInTheGrace(false);

    expect(await readSubscription(subscriber.subscription.id)).toMatchObject({
      status: "ACTIVE",
      autoRenew: false,
      cardToken: null,
      nextChargeAt: null,
    });

    await runAfterThePeriod(subscriber);

    expect(countCharges(subscriber.stand)).toBe(0);
    expect(await readSubscription(subscriber.subscription.id)).toMatchObject({ status: "EXPIRED" });
  });
});
