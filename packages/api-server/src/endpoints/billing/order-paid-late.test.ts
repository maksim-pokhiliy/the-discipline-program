import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { refundInvoice } from "../../test/fake-payment";
import {
  cleanupOrderFixtures,
  createAccount,
  createHolder,
  createOrderStand,
  fourWeeksAfter,
  listPurchasesFor,
} from "../../test/order-fixtures";
import { openCheckout, openOrder, payPage, startAsHolder, tellOrder } from "../../test/order-flows";
import { listTransactions } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_MINUTE } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { createPaidSubscription, readPurchase } from "../../test/storefront-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

describe("a holder's order whose page was paid with a wrong sum", () => {
  it("is asked about once and reported once, however often its page is looked at", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openCheckout(stand, await startAsHolder(stand, await createHolder(ids)));

    payPage(stand, opened);
    opened.invoice.facts = { ...opened.invoice.facts, amountCents: 1 };

    for (let looks = 0; looks < 3; looks += 1) {
      await stand.orders.askBank(opened.secret);
      stand.clock.advance(MS_PER_MINUTE);
    }

    expect(stand.payment.countCalls("fetchPurchase")).toBe(1);
    expect(observers.reports).toHaveLength(1);
    expect(await listPurchasesFor(stand)).toMatchObject([
      { stage: "UNCONFIRMED", failureCode: "MISMATCH" },
    ]);
  });
});

describe("a payment whose lost message named only the order", () => {
  it("begins its period, and is what it was, at the instant that message told", async () => {
    const stand = await createOrderStand(ids);
    const { email, id: userId } = await createAccount(ids);
    const startedAt = stand.clock.now();

    await createPaidSubscription(userId, stand.onSale, {
      autoRenew: false,
      currentPeriodStart: after(startedAt, -28 * MS_PER_DAY),
      currentPeriodEnd: after(startedAt, 20 * MS_PER_MINUTE),
    });

    const opened = await openOrder(stand, { email });

    stand.clock.advance(30 * MS_PER_MINUTE);

    const paidAt = stand.clock.now();

    payPage(stand, opened);
    await loseMessage(stand, opened.invoice);
    stand.clock.advance(30 * MS_PER_MINUTE);
    refundInvoice(opened.invoice, stand.clock.now(), 1);
    await tellOrder(stand, opened);

    const payments = await listTransactions(userId);

    expect(payments.find(({ kind }) => kind === "ONE_OFF")).toMatchObject({
      paidAt,
      periodStart: paidAt,
      periodEnd: fourWeeksAfter(paidAt),
    });
    expect(await readPurchase(opened.order.id)).toMatchObject({ kind: "NEW" });
  });
});

describe("a payment heard of after the period before it has ended", () => {
  it("is an extension when it was made within that period", async () => {
    const stand = await createOrderStand(ids);
    const { email, id: userId } = await createAccount(ids);
    const startedAt = stand.clock.now();
    const periodEnd = after(startedAt, 20 * MS_PER_MINUTE);

    await createPaidSubscription(userId, stand.onSale, {
      autoRenew: false,
      currentPeriodStart: after(startedAt, -28 * MS_PER_DAY),
      currentPeriodEnd: periodEnd,
    });

    const opened = await openOrder(stand, { email });

    payPage(stand, opened);
    stand.clock.advance(30 * MS_PER_MINUTE);
    await tellOrder(stand, opened);

    expect(await readPurchase(opened.order.id)).toMatchObject({ kind: "EXTENSION" });
    expect(await listTransactions(userId)).toMatchObject([{ periodStart: periodEnd }]);
  });
});
