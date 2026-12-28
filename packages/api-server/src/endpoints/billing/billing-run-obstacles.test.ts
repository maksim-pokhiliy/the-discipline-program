import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  createNeighbour,
  createUnansweredCharge,
  createUntakenCharge,
  errorEventsOf,
  failReads,
  listRenewals,
  payCharges,
  readRow,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { createAppliedPurchase, createInvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  MS_PER_SECOND,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after, createInvoicedRenewal, createSubscriber } from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

const RECORD_FAILED = "billing.recovery.failed";
const HOURS_LEFT_OF_THE_FIRST_DAY = 22;
const TWO_DAYS_IN_HOURS = 48;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createExpiredPage = (stand: PurchaseStand) =>
  createInvoicedPurchase(stand, {
    createdAt: after(PURCHASE_NOW, -2 * MS_PER_HOUR),
    expiresAt: after(PURCHASE_NOW, -MS_PER_HOUR),
  });

const countReads = ({ payment }: PurchaseStand): number => payment.countCalls("fetchPurchase");

describe("a question that always meets an outage", () => {
  it("is a warning in its first day and an error once a day after it", async () => {
    const { stand, purchase } = await createUnansweredCharge(ids, { ageMs: MS_PER_HOUR });

    failReads(stand, new TimeoutError());
    await runHourly(stand, HOURS_LEFT_OF_THE_FIRST_DAY);

    expect(observers.linesOf(RECORD_FAILED)).toEqual(
      Array.from({ length: HOURS_LEFT_OF_THE_FIRST_DAY }, () => ({
        level: "warn",
        message: RECORD_FAILED,
        data: { purchaseId: purchase.id, code: "TIMEOUT" },
      })),
    );

    const errorsOfTheFirstDay = errorEventsOf(observers).length;

    await runHourly(stand, TWO_DAYS_IN_HOURS);

    expect(errorEventsOf(observers).slice(errorsOfTheFirstDay)).toEqual([
      RECORD_FAILED,
      RECORD_FAILED,
    ]);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "CLAIMED" });
  });

  it("is asked after the younger ones although it waits longer", async () => {
    const stand = await createPurchaseStand(ids);
    const doubt = await createInvoicedRenewal(stand, {
      stage: "UNCONFIRMED",
      ageMs: 3 * MS_PER_DAY,
    });
    const page = await createExpiredPage(stand);

    await cleanupRaw.purchase.update({
      where: { id: page.purchase.id },
      data: { checkedAt: after(PURCHASE_NOW, -MS_PER_HOUR) },
    });
    await runOf(stand);

    expect(stand.payment.calls.map(({ subject }) => subject)).toEqual([
      page.invoice.providerRef,
      doubt.invoice.providerRef,
    ]);
  });
});

describe("the check of a payment that meets an outage", () => {
  it("ends the list in the first day of the payment and is made again in the next run", async () => {
    const stand = await createPurchaseStand(ids);

    await createAppliedPurchase(stand, {
      period: {
        paidAt: PURCHASE_NOW,
        periodStart: PURCHASE_NOW,
        periodEnd: after(PURCHASE_NOW, 7 * MS_PER_DAY),
      },
      purchase: { deliveredAt: PURCHASE_NOW },
    });
    failReads(stand, new TimeoutError());

    expect((await runOf(stand)).refundChecks).toMatchObject({ stoppedBy: "OUTAGE" });

    await runHourly(stand, 1);
    expect(countReads(stand)).toBe(2);
  });

  it("does not end the list later on", async () => {
    const { stand } = await createSubscriber(ids, { form: "running" });

    failReads(stand, new TimeoutError());

    expect((await runOf(stand)).refundChecks).toEqual({ done: 0, failed: 1, stoppedBy: null });
    expect(errorEventsOf(observers)).toEqual([RECORD_FAILED]);
  });
});

describe("a due row without a card whose purchase meets an outage", () => {
  it("goes behind the others", async () => {
    const { stand, invoice } = await createSubscriber(ids, {
      endsAt: after(PURCHASE_NOW, -MS_PER_HOUR),
      subscription: { cardToken: null },
    });
    const other = await createNeighbour(ids, stand);

    stand.payment.hooks.beforeFetch = async (asked) => {
      if (asked === invoice) {
        throw new TimeoutError();
      }
    };
    payCharges(stand);

    expect((await runOf(stand)).charges).toMatchObject({ paid: 0, stoppedBy: "OUTAGE" });
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      nextChargeAt: after(PURCHASE_NOW, 30 * MS_PER_MINUTE),
    });

    await runHourly(stand, 1);
    expect(await listRenewals(other)).toMatchObject([{ stage: "PAID" }]);
  });
});

describe("questions that take the time of a run", () => {
  it("start no item after 100 seconds and leave the charges the rest", async () => {
    const stand = await createPurchaseStand(ids);

    await createNeighbour(ids, stand);

    const pages = [
      await createExpiredPage(stand),
      await createExpiredPage(stand),
      await createExpiredPage(stand),
    ].map(({ invoice }) => invoice);

    payCharges(stand);
    stand.payment.hooks.beforeFetch = async (asked) => {
      if (pages.includes(asked)) {
        stand.clock.advance(51 * MS_PER_SECOND);
      }
    };

    const { questions, charges } = await runOf(stand);

    expect(questions).toMatchObject({ done: 2, stoppedBy: "TIME" });
    expect(charges).toMatchObject({ paid: 1, stoppedBy: null });
    expect(countCharges(stand)).toBe(1);
  });
});

describe("a charge whose invoice id arrives while the run gives it up", () => {
  it("is not closed and not reported", async () => {
    const { stand, purchase } = await createUntakenCharge(ids, { ageMs: MS_PER_DAY });
    const providerRef = `told-${purchase.id}`;

    stand.payment.hooks.onList = async () => {
      await cleanupRaw.purchase.update({ where: { id: purchase.id }, data: { providerRef } });

      return [];
    };
    await runOf(stand);

    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "CLAIMED", providerRef });
    expect(errorEventsOf(observers)).toEqual([]);
  });
});

describe("a page that a person has because of a mismatch", () => {
  it("is asked once for a new message and then left alone", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase, invoice } = await createExpiredPage(stand);

    payInvoice(invoice, purchase.createdAt);
    invoice.facts = { ...invoice.facts, amountCents: 1 };
    await runOf(stand);
    await loseMessage(stand, invoice);

    const reads = countReads(stand);

    await runHourly(stand, 3);

    expect(countReads(stand)).toBe(reads + 1);
    expect(observers.linesOf("billing.webhook.mismatch")).toHaveLength(1);
    expect(
      await cleanupRaw.billingWebhookEvent.findMany({ where: { purchaseId: purchase.id } }),
    ).toMatchObject([{ processedAt: expect.any(Date), error: "INVOICE_MISMATCH" }]);
  });
});
