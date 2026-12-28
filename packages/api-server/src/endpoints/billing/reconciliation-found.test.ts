import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTrackedWebhookEvent,
} from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  createUnansweredCharge,
  createUntakenCharge,
  DECLINED_BY_BANK,
  listRenewalPayments,
  readRow,
  runOf,
} from "../../test/billing-run-fixtures";
import { failInvoice, payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createAppliedPurchase,
  listEventsOf,
  listLiveEnrollments,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  endOfLifeOf,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  MS_PER_SECOND,
  openPage,
} from "../../test/purchase-stand";
import { after, GRACE_MS, NEXT_PERIOD_END, PERIOD_END } from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

const FIVE_MINUTES = 5 * MS_PER_MINUTE;
const TEN_MINUTES = 10 * MS_PER_MINUTE;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createPage = async () => {
  const stand = await createPurchaseStand(ids);

  return { stand, ...(await openPage(stand)) };
};

describe("a page whose message was lost", () => {
  it("is applied and its program delivered when it was paid", async () => {
    const { stand, invoice, purchase } = await createPage();
    const paidAt = stand.clock.now();

    payInvoice(invoice, paidAt);
    stand.clock.set(endOfLifeOf(purchase));
    await runOf(stand);

    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "PAID",
      deliveredAt: expect.any(Date),
    });
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      status: "ACTIVE",
      currentPeriodStart: paidAt,
    });
    expect(await listLiveEnrollments(stand.buyer.id)).toMatchObject([
      { planId: stand.onSale.plans[0]?.id, status: "ACTIVE" },
    ]);
  });

  it("is closed when it expired", async () => {
    const { stand, invoice, purchase } = await createPage();

    invoice.status = "EXPIRED";
    stand.clock.set(endOfLifeOf(purchase));
    await runOf(stand);

    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "CLOSED" });
  });

  it("is asked from 30 seconds after its hour and not before", async () => {
    const { stand, purchase } = await createPage();

    stand.clock.set(after(endOfLifeOf(purchase), -1));
    await runOf(stand);
    expect(stand.payment.countCalls("fetchPurchase")).toBe(0);

    stand.clock.advance(1);
    await runOf(stand);
    expect(stand.payment.countCalls("fetchPurchase")).toBe(1);
  });
});

describe("a payment that was left half done", () => {
  it("is delivered when only its program is missing", async () => {
    const stand = await createPurchaseStand(ids);

    stand.clock.advance(MS_PER_HOUR);

    const { purchase, subscription } = await createAppliedPurchase(stand);

    await runOf(stand);

    expect((await readPurchase(purchase.id)).deliveredAt).not.toBeNull();
    expect(await listLiveEnrollments(stand.buyer.id)).toMatchObject([
      { planId: stand.onSale.plans[0]?.id, subscriptionId: subscription.id },
    ]);
  });

  it("is finished when its message was left unfinished", async () => {
    const { stand, invoice, purchase } = await createPage();

    payInvoice(invoice, stand.clock.now());
    await loseMessage(stand, invoice);
    stand.clock.advance(MS_PER_MINUTE);
    await runOf(stand);

    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "PAID" });
    expect(await listEventsOf(ids, invoice)).toMatchObject([
      { processedAt: expect.any(Date), error: null },
    ]);
  });
});

describe("a charge without an outcome", () => {
  it.each([
    ["by the status when its invoice id is known", true, 0],
    ["by the statement when it is not", false, 1],
  ])("is found and applied %s", async (_name, isRefStored, statements) => {
    const { stand, purchase, invoice } = await createUnansweredCharge(ids, {
      ageMs: MS_PER_HOUR,
      isRefStored,
    });

    payInvoice(invoice, PERIOD_END);
    await runOf(stand);

    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "PAID",
      providerRef: invoice.providerRef,
    });
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      currentPeriodStart: PERIOD_END,
      currentPeriodEnd: NEXT_PERIOD_END,
    });
    expect(await listRenewalPayments(stand)).toHaveLength(1);
    expect(stand.payment.countCalls("listPayments")).toBe(statements);
    expect(countCharges(stand)).toBe(0);
  });

  it("opens the grace from the run that learns of the decline", async () => {
    const { stand, purchase, invoice } = await createUnansweredCharge(ids, {
      ageMs: MS_PER_HOUR,
      isRefStored: false,
    });

    failInvoice(invoice, PERIOD_END, DECLINED_BY_BANK);
    await runOf(stand);

    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: DECLINED_BY_BANK,
    });
    expect(await readRow(stand)).toMatchObject({
      status: "PAST_DUE",
      graceEndsAt: after(stand.clock.now(), GRACE_MS),
    });
  });

  it("is looked for by our reference among the other payments of the statement", async () => {
    const { stand, purchase, invoice } = await createUnansweredCharge(ids, {
      ageMs: MS_PER_HOUR,
      isRefStored: false,
    });

    payInvoice(invoice, PERIOD_END);
    stand.payment.hooks.onList = async () => [
      { providerRef: "test-invoice-of-another", reference: "another-reference" },
      { providerRef: "test-invoice-of-nobody", reference: null },
      { providerRef: invoice.providerRef, reference: purchase.id },
    ];
    await runOf(stand);

    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "PAID",
      providerRef: invoice.providerRef,
    });
  });

  it("is looked for once, from ten minutes before its record to an hour after it", async () => {
    const { stand, purchase } = await createUntakenCharge(ids, { ageMs: 3 * MS_PER_HOUR });
    const from = after(purchase.createdAt, -TEN_MINUTES).toISOString();
    const to = after(purchase.createdAt, MS_PER_HOUR).toISOString();

    await runOf(stand);

    expect(stand.payment.calls).toEqual([{ method: "listPayments", subject: `${from}/${to}` }]);
  });

  it("is asked about once its record is older than five minutes and not before", async () => {
    const { stand } = await createUntakenCharge(ids, { ageMs: FIVE_MINUTES - 1 });

    await runOf(stand);
    expect(stand.payment.calls).toEqual([]);

    stand.clock.advance(MS_PER_SECOND);
    await runOf(stand);
    expect(stand.payment.countCalls("listPayments")).toBe(1);
  });
});

describe("a message about a purchase we do not hold", () => {
  const receive = async (ageMs: number) => {
    const stand = await createPurchaseStand(ids);
    const { id } = await createTrackedWebhookEvent(ids, {
      receivedAt: after(stand.clock.now(), -ageMs),
    });

    await runOf(stand);

    return cleanupRaw.billingWebhookEvent.findUniqueOrThrow({ where: { id } });
  };

  it("waits for its first day", async () => {
    expect(await receive(24 * MS_PER_HOUR - 1)).toMatchObject({ processedAt: null });
  });

  it("is finished as unknown after it", async () => {
    expect(await receive(24 * MS_PER_HOUR)).toMatchObject({
      processedAt: expect.any(Date),
      error: "UNKNOWN_PURCHASE",
    });
  });
});
