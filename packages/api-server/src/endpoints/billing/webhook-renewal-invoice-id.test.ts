import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { type PurchaseStatus } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  createUnansweredCharge,
  createUntakenCharge,
  listRenewalPayments,
  listRenewals,
  readRow,
  renew,
  runHourly,
} from "../../test/billing-run-fixtures";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import { createInvoicedPurchase, listEventsOf } from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_HOUR } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { createSubscriber, NEXT_PERIOD_END, PERIOD_END } from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

const HOURS_OF_TWO_DAYS = 48;
const TOLD: PurchaseStatus[] = [
  "PROCESSING",
  "AWAITING_PAYMENT",
  "HELD",
  "SUCCEEDED",
  "FAILED",
  "EXPIRED",
];

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createChargeWithoutId = () =>
  createUnansweredCharge(ids, { ageMs: MS_PER_HOUR, isRefStored: false });

describe("a charge whose reply was lost and which the statement does not show", () => {
  it("is found by the invoice id that a message told, and is made once", async () => {
    const { stand } = await createSubscriber(ids);

    stand.payment.hooks.onList = async () => [];
    stand.payment.hooks.onCharge = async () => {
      throw new TimeoutError("monobank did not answer in time");
    };

    expect(await renew(stand)).toEqual({ kind: "UNANSWERED" });

    const [charge] = await listRenewals(stand);
    const invoice = stand.payment.invoiceFor(charge?.id ?? "");

    await stand.webhook.receive(stand.payment.tell(invoice));
    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLAIMED", providerRef: invoice.providerRef },
    ]);

    payInvoice(invoice, stand.clock.now());
    await runHourly(stand, HOURS_OF_TWO_DAYS);

    expect(await listRenewals(stand)).toMatchObject([{ stage: "PAID" }]);
    expect(await listRenewalPayments(stand)).toHaveLength(1);
    expect(countCharges(stand)).toBe(1);
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      currentPeriodStart: PERIOD_END,
      currentPeriodEnd: NEXT_PERIOD_END,
    });
  });
});

describe("a message about a charge without an invoice id", () => {
  it.each(TOLD)("gives the id and nothing else when it tells %s", async (status) => {
    const { stand, purchase, invoice } = await createChargeWithoutId();
    const before = await readRow(stand);

    await outcomeOf(stand.webhook.receive(stand.payment.tell(invoice, { told: { status } })));

    expect(await readPurchase(purchase.id)).toMatchObject({
      providerRef: invoice.providerRef,
      stage: "CLAIMED",
      failureCode: null,
    });
    expect(await readRow(stand)).toEqual(before);
    expect(await listRenewalPayments(stand)).toEqual([]);
  });

  it("gives the id also when the status cannot be read", async () => {
    const { stand, purchase, invoice } = await createChargeWithoutId();

    payInvoice(invoice, PERIOD_END);
    await loseMessage(stand, invoice);

    expect(await readPurchase(purchase.id)).toMatchObject({
      providerRef: invoice.providerRef,
      stage: "CLAIMED",
    });
  });
});

describe("a message whose invoice id cannot be stored", () => {
  it("fails and stays unfinished, and its second delivery stores the id", async () => {
    const { stand, purchase, invoice } = await createChargeWithoutId();
    const message = stand.payment.tell(invoice);
    const refusal = await refuseWrites({
      table: "app_purchases",
      column: "providerRef",
      value: invoice.providerRef,
    });

    try {
      await expect(stand.webhook.receive(message)).rejects.toThrow();
      expect(await refusal.countRefused()).toBeGreaterThan(0);
    } finally {
      await refusal.allow();
    }

    expect(await listEventsOf(ids, invoice)).toMatchObject([
      { processedAt: null, error: expect.any(String) },
    ]);

    await stand.webhook.receive(message);

    expect((await readPurchase(purchase.id)).providerRef).toBe(invoice.providerRef);
    expect(await listEventsOf(ids, invoice)).toMatchObject([
      { processedAt: expect.any(Date), error: null },
    ]);
  });
});

describe("the invoice id of a record", () => {
  it("is not replaced by another one that a message tells", async () => {
    const { stand, purchase, invoice } = await createUnansweredCharge(ids, { ageMs: MS_PER_HOUR });
    const another = stand.payment.addInvoice(invoice.input, "PROCESSING");

    await stand.webhook.receive(stand.payment.tell(another));

    expect(await readPurchase(purchase.id)).toMatchObject({
      providerRef: invoice.providerRef,
      stage: "CLAIMED",
    });
  });

  it("goes only to the charge whose reference the message carries", async () => {
    const { stand, purchase } = await createUntakenCharge(ids, { ageMs: MS_PER_HOUR });
    const told = await createChargeWithoutId();

    await told.stand.webhook.receive(told.stand.payment.tell(told.invoice));

    expect((await readPurchase(told.purchase.id)).providerRef).toBe(told.invoice.providerRef);
    expect((await readPurchase(purchase.id)).providerRef).toBeNull();
    expect(stand.payment.calls).toEqual([]);
  });

  it("is not taken for a page by a message that tells of no payment yet", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase, invoice } = await createInvoicedPurchase(stand, { stage: "CLAIMED" });

    invoice.status = "PROCESSING";
    await stand.webhook.receive(stand.payment.tell(invoice));

    expect((await readPurchase(purchase.id)).providerRef).toBeNull();
  });
});
