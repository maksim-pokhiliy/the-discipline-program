import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { failReads, runHourly, runOf } from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { createAppliedPurchase, createInvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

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
