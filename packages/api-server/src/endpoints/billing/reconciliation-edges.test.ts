import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTrackedWebhookEvent,
} from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  createUntakenCharge,
  errorEventsOf,
  failReads,
  OUTAGES,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import {
  after,
  CHARGE_LIFE_MS,
  createInvoicedRenewal,
  createSubscriber,
} from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

import { askOpenQuestions, checkRunningPayments, type ListResult } from "./reconciliation";

const RUN_MS = 150_000;
const DAYS_OF_DOUBT = 3;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type List = typeof askOpenQuestions;

const workOn = (list: List, { payment, clock }: PurchaseStand): Promise<ListResult> =>
  list({ payment: payment.port, now: clock.now }, { deadline: after(clock.now(), RUN_MS) });

const createDoubt = (stand: PurchaseStand) =>
  createInvoicedRenewal(stand, { stage: "UNCONFIRMED", ageMs: DAYS_OF_DOUBT * MS_PER_DAY });

const createExpiredPage = (stand: PurchaseStand) =>
  createInvoicedPurchase(stand, {
    createdAt: after(stand.clock.now(), -2 * MS_PER_HOUR),
    expiresAt: after(stand.clock.now(), -MS_PER_HOUR),
  });

const countReads = ({ payment }: PurchaseStand): number => payment.countCalls("fetchPurchase");

describe("a record that is asked once a day", () => {
  it("is asked again in the next run after an outage", async () => {
    const stand = await createPurchaseStand(ids);

    await createDoubt(stand);
    failReads(stand, new TimeoutError());
    expect(await workOn(askOpenQuestions, stand)).toEqual({
      done: 0,
      failed: 1,
      stoppedBy: "OUTAGE",
    });

    stand.payment.hooks.beforeFetch = undefined;
    stand.clock.advance(MS_PER_HOUR);
    expect(await workOn(askOpenQuestions, stand)).toEqual({ done: 1, failed: 0, stoppedBy: null });

    stand.clock.advance(MS_PER_HOUR);
    await workOn(askOpenQuestions, stand);
    expect(countReads(stand)).toBe(2);
  });

  it("does not hide the others when each read of it is an outage", async () => {
    const stand = await createPurchaseStand(ids);
    const doubt = await createDoubt(stand);
    const paid = await createExpiredPage(stand);

    await cleanupRaw.purchase.update({
      where: { id: paid.purchase.id },
      data: { checkedAt: after(stand.clock.now(), -MS_PER_HOUR) },
    });
    payInvoice(paid.invoice, paid.purchase.createdAt);
    stand.payment.hooks.beforeFetch = async (invoice) => {
      if (invoice === doubt.invoice) {
        throw new TimeoutError();
      }
    };

    expect(await workOn(askOpenQuestions, stand)).toMatchObject({ done: 1, stoppedBy: "OUTAGE" });
    expect(await readPurchase(paid.purchase.id)).toMatchObject({ stage: "PAID" });
  });

  it("is asked again in the next run after an outage of the refund check", async () => {
    const { stand } = await createSubscriber(ids, { form: "running" });

    failReads(stand, new TimeoutError());
    expect(await workOn(checkRunningPayments, stand)).toMatchObject({ stoppedBy: "OUTAGE" });

    stand.payment.hooks.beforeFetch = undefined;
    stand.clock.advance(MS_PER_HOUR);
    expect(await workOn(checkRunningPayments, stand)).toEqual({
      done: 1,
      failed: 0,
      stoppedBy: null,
    });
  });
});

describe("a list after its deadline", () => {
  it("asks nothing", async () => {
    const stand = await createPurchaseStand(ids);
    const { payment, clock } = stand;

    await createDoubt(stand);

    expect(
      await askOpenQuestions({ payment: payment.port, now: clock.now }, { deadline: clock.now() }),
    ).toEqual({ done: 0, failed: 0, stoppedBy: "TIME" });
    expect(payment.calls).toEqual([]);
  });
});

describe("two runs that meet at one record", () => {
  it("report the mismatch of a page once and finish its message with it", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase, invoice } = await createExpiredPage(stand);

    payInvoice(invoice, purchase.createdAt);
    await loseMessage(stand, invoice);

    const before = errorEventsOf(observers).length;

    invoice.facts = { ...invoice.facts, amountCents: 1 };
    await Promise.all([workOn(askOpenQuestions, stand), workOn(askOpenQuestions, stand)]);

    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "UNCONFIRMED",
      failureCode: "MISMATCH",
    });
    expect(errorEventsOf(observers).slice(before)).toEqual(["billing.webhook.mismatch"]);
    expect(
      await cleanupRaw.billingWebhookEvent.findMany({ where: { purchaseId: purchase.id } }),
    ).toMatchObject([{ processedAt: expect.any(Date), error: "INVOICE_MISMATCH" }]);
  });
});

describe("a message that tells nothing of a purchase without an invoice", () => {
  it("is finished without a question", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase } = await createInvoicedPurchase(stand, { stage: "UNCONFIRMED" });
    const { id } = await createTrackedWebhookEvent(ids, {
      purchaseId: purchase.id,
      receivedAt: stand.clock.now(),
    });

    await workOn(askOpenQuestions, stand);

    expect(stand.payment.calls).toEqual([]);
    expect(await cleanupRaw.billingWebhookEvent.findUniqueOrThrow({ where: { id } })).toMatchObject(
      { processedAt: expect.any(Date), error: null },
    );
  });
});

describe("a charge found in the statement", () => {
  it.each(OUTAGES)(
    "keeps its invoice id when the read after it meets %s",
    async (_name, toError) => {
      const { stand, purchase } = await createUntakenCharge(ids, { ageMs: CHARGE_LIFE_MS });
      const invoice = stand.payment.addInvoice(
        { ...(await createExpiredPage(stand)).invoice.input, reference: purchase.id },
        "PROCESSING",
      );

      invoice.facts = { ...invoice.facts, createdAt: purchase.createdAt };
      failReads(stand, await toError());
      await cleanupRaw.purchase.updateMany({
        where: { userId: stand.buyer.id, stage: "OPEN" },
        data: { stage: "CLOSED" },
      });

      expect(await workOn(askOpenQuestions, stand)).toMatchObject({ stoppedBy: "OUTAGE" });
      expect(await readPurchase(purchase.id)).toMatchObject({
        stage: "CLAIMED",
        providerRef: invoice.providerRef,
      });
    },
  );
});

describe("a payment that the database refuses to write", () => {
  it("fails its own question only and is applied by a later run", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase, invoice } = await createExpiredPage(stand);

    payInvoice(invoice, purchase.createdAt);

    const refused = await refuseWrites({
      table: "app_transactions",
      column: "userId",
      value: stand.buyer.id,
    });

    try {
      expect(await workOn(askOpenQuestions, stand)).toEqual({
        done: 0,
        failed: 1,
        stoppedBy: null,
      });
    } finally {
      await refused.allow();
    }

    stand.clock.advance(MS_PER_HOUR);
    await workOn(askOpenQuestions, stand);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "PAID" });
  });
});
