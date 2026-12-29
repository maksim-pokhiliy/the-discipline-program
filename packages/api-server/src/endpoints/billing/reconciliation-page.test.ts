import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  createUnansweredCharge,
  errorEventsOf,
  failReads,
  OUTAGES,
  readRow,
  REJECTION,
  runHourly,
  runOf,
  UNREADABLE_ANSWER,
  withoutPause,
} from "../../test/billing-run-fixtures";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import { createInvoicedPurchase, readSubscriptionTo } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";

const A_DAY_PAST_ITS_END = MS_PER_DAY + MS_PER_MINUTE;
const WITHIN_A_DAY_OF_ITS_END = 22 * MS_PER_HOUR;
const HOURS_OF_THREE_DAYS = 72;
const OTHER_AMOUNT_CENTS = 777;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createPagePastItsEnd = async (pastMs: number) => {
  const stand = await createPurchaseStand(ids);
  const expiresAt = after(PURCHASE_NOW, -pastMs);
  const page = await createInvoicedPurchase(stand, {
    createdAt: after(expiresAt, -MS_PER_HOUR),
    expiresAt,
  });

  return { stand, ...page };
};

const start = ({ api, buyer, onSale }: PurchaseStand) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }));

const NO_END: [string, (stand: PurchaseStand) => Promise<void>][] = [
  ["Monobank rejects the question", async (stand) => failReads(stand, await REJECTION[1]())],
  ["nobody can read the answer", async (stand) => failReads(stand, await UNREADABLE_ANSWER[1]())],
  ["it can still be paid by its status", async () => undefined],
];

describe("a page without an end", () => {
  it.each(NO_END)("stays open within a day of its hour when %s", async (_name, answer) => {
    const { stand, purchase } = await createPagePastItsEnd(WITHIN_A_DAY_OF_ITS_END);

    await answer(stand);
    await runOf(stand);

    expect(stand.payment.countCalls("fetchPurchase")).toBe(1);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "OPEN" });
    expect(errorEventsOf(observers)).toEqual([]);
  });

  it.each(NO_END)("stops blocking its programs a day later when %s", async (_name, answer) => {
    const { stand, purchase } = await createPagePastItsEnd(A_DAY_PAST_ITS_END);

    await answer(stand);
    await runOf(stand);

    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "UNCONFIRMED" });
    expect(observers.linesOf("billing.purchase.page_without_end")).toHaveLength(1);
    expect(await start(stand)).toMatchObject({ kind: "answered" });
    expect(stand.payment.countCalls("createPurchase")).toBe(1);
  });

  it.each(OUTAGES)("stays open however old it is after %s", async (_name, toError) => {
    const { stand, purchase } = await createPagePastItsEnd(3 * MS_PER_DAY);

    failReads(stand, await toError());
    await runOf(stand);

    expect(stand.payment.countCalls("fetchPurchase")).toBe(1);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "OPEN" });
  });

  it("is still applied when it is paid late", async () => {
    const { stand, purchase, invoice } = await createPagePastItsEnd(A_DAY_PAST_ITS_END);

    await runOf(stand);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "UNCONFIRMED" });

    payInvoice(invoice, stand.clock.now());
    stand.clock.advance(MS_PER_DAY);
    await runOf(stand);

    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "PAID" });
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      status: "ACTIVE",
      currentPeriodStart: PURCHASE_NOW,
    });
  });
});

describe("an invoice that does not match its record", () => {
  it("moves a page to a person at once and is not asked about again", async () => {
    const { stand, purchase, invoice } = await createPagePastItsEnd(MS_PER_HOUR);

    payInvoice(invoice, stand.clock.now());
    invoice.facts = { ...invoice.facts, amountCents: OTHER_AMOUNT_CENTS };
    await runOf(stand);

    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "UNCONFIRMED",
      failureCode: "MISMATCH",
    });
    expect(errorEventsOf(observers)).toHaveLength(1);

    await runHourly(stand, HOURS_OF_THREE_DAYS);
    expect(stand.payment.countCalls("fetchPurchase")).toBe(1);
    expect(errorEventsOf(observers)).toHaveLength(1);
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toBeNull();
  });

  it("moves a charge to a person at once, and the period is not charged again", async () => {
    const { stand, purchase, invoice } = await createUnansweredCharge(ids, { ageMs: MS_PER_HOUR });
    const before = await readRow(stand);

    payInvoice(invoice, stand.clock.now());
    invoice.facts = { ...invoice.facts, amountCents: OTHER_AMOUNT_CENTS };
    await runOf(stand);

    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "UNCONFIRMED",
      failureCode: "MISMATCH",
    });
    expect(errorEventsOf(observers)).toHaveLength(1);
    expect(await readRow(stand)).toEqual(before);

    await runHourly(stand, HOURS_OF_THREE_DAYS);
    expect(stand.payment.countCalls("fetchPurchase")).toBe(1);
    expect(countCharges(stand)).toBe(0);
    expect(withoutPause(await readRow(stand))).toEqual(withoutPause(before));
  });
});
