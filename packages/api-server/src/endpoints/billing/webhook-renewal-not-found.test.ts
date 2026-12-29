import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { type PurchaseStatus } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  listRenewalPayments,
  listRenewals,
  readRow,
  renew,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { listEventsOf } from "../../test/payment-fixtures";
import { MS_PER_HOUR } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import {
  after,
  CHARGE_LIFE_MS,
  createInvoicedRenewal,
  createSubscriber,
  NEXT_PERIOD_END,
  PERIOD_END,
} from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

const HOURS_OF_TWO_DAYS = 48;
const IN_PROGRESS: PurchaseStatus[] = ["PROCESSING", "AWAITING_PAYMENT", "HELD"];
const OTHER_REASONS = ["59", "HTTP_401", "CARD_UNREADABLE", "EXPIRED"];

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createClosedCharge = async (failureCode: string) => {
  const { stand } = await createSubscriber(ids);

  return {
    stand,
    ...(await createInvoicedRenewal(stand, {
      stage: "CLOSED",
      failureCode,
      ageMs: CHARGE_LIFE_MS,
      isRefStored: false,
    })),
  };
};

describe("a charge that was closed as not found and then told of by a message", () => {
  it("is not charged a second time, and its payment is found without its message", async () => {
    const { stand } = await createSubscriber(ids);

    stand.payment.hooks.onList = async () => [];
    stand.payment.hooks.onCharge = async () => {
      throw new TimeoutError("monobank did not answer in time");
    };

    expect(await renew(stand)).toEqual({ kind: "UNANSWERED" });

    await cleanupRaw.subscription.updateMany({
      where: { userId: stand.buyer.id },
      data: { nextChargeAt: after(PERIOD_END, CHARGE_LIFE_MS + MS_PER_HOUR) },
    });
    stand.clock.advance(CHARGE_LIFE_MS);
    await runOf(stand);

    const [charge] = await listRenewals(stand);
    const invoice = stand.payment.invoiceFor(charge?.id ?? "");

    expect(charge).toMatchObject({ stage: "CLOSED", failureCode: "NOT_FOUND" });

    await stand.webhook.receive(stand.payment.tell(invoice));
    await runHourly(stand, 2);

    expect(countCharges(stand)).toBe(1);
    expect(await listRenewals(stand)).toMatchObject([
      { stage: "UNCONFIRMED", providerRef: invoice.providerRef },
    ]);

    payInvoice(invoice, stand.clock.now());
    await runHourly(stand, HOURS_OF_TWO_DAYS);

    expect(countCharges(stand)).toBe(1);
    expect(await listRenewals(stand)).toMatchObject([{ stage: "PAID" }]);
    expect(await listRenewalPayments(stand)).toHaveLength(1);
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      currentPeriodStart: PERIOD_END,
      currentPeriodEnd: NEXT_PERIOD_END,
    });
  });

  it.each(IN_PROGRESS)("is a person's again, with its invoice id, by a told %s", async (status) => {
    const { stand, purchase, invoice } = await createClosedCharge("NOT_FOUND");

    invoice.status = status;
    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "UNCONFIRMED",
      failureCode: "NO_ANSWER",
      providerRef: invoice.providerRef,
    });
  });

  it("is a person's again also when the told payment cannot be read", async () => {
    const { stand, purchase, invoice } = await createClosedCharge("NOT_FOUND");

    payInvoice(invoice, stand.clock.now());
    await loseMessage(stand, invoice);

    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "UNCONFIRMED",
      failureCode: "NO_ANSWER",
      providerRef: invoice.providerRef,
    });
  });

  it("gets the invoice id and the stage together or not at all", async () => {
    const { stand, purchase, invoice } = await createClosedCharge("NOT_FOUND");
    const refusal = await refuseWrites({
      table: "app_purchases",
      column: "stage",
      value: "UNCONFIRMED",
    });

    try {
      await Promise.allSettled([stand.webhook.receive(stand.payment.tell(invoice))]);
      expect(await refusal.countRefused()).toBeGreaterThan(0);
    } finally {
      await refusal.allow();
    }

    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "CLOSED", providerRef: null });
    expect(await listEventsOf(ids, invoice)).toMatchObject([{ processedAt: null }]);
  });
});

describe("a charge that was given up for another reason", () => {
  it.each(OTHER_REASONS)("gets the told invoice id and stays closed: %s", async (failureCode) => {
    const { stand, purchase, invoice } = await createClosedCharge(failureCode);

    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await readPurchase(purchase.id)).toMatchObject({
      providerRef: invoice.providerRef,
      stage: "CLOSED",
      failureCode,
    });
  });

  it("gets the told invoice id and still waits for a person when nobody had an answer", async () => {
    const { stand } = await createSubscriber(ids);
    const { purchase, invoice } = await createInvoicedRenewal(stand, {
      stage: "UNCONFIRMED",
      failureCode: "NO_ANSWER",
      ageMs: CHARGE_LIFE_MS,
      isRefStored: false,
    });

    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await readPurchase(purchase.id)).toMatchObject({
      providerRef: invoice.providerRef,
      stage: "UNCONFIRMED",
      failureCode: "NO_ANSWER",
    });
  });
});
