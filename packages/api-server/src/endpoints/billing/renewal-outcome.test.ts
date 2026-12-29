import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InternalServerError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { errorEventsOf, readRow } from "../../test/billing-run-fixtures";
import { failInvoice } from "../../test/fake-payment";
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE } from "../../test/purchase-stand";
import {
  after,
  createInvoicedRenewal,
  createRenewalRecord,
  createSubscriber,
  GRACE_MS,
  PERIOD_END,
  REPEAT_MS,
} from "../../test/renewal-fixtures";
import { settleByMessage, settleByRead } from "../../test/settlement-doors";
import { readPurchase } from "../../test/storefront-fixtures";

import { isAccessRefused, rejectionOf } from "./billing-report";
import { chargeEndOf } from "./charge-verdict";
import { declineWithoutCard } from "./renewal-decline";
import { closeUnfoundCharge, noteRefusedCharge } from "./renewal-outcome";

const INSUFFICIENT_FUNDS = "59";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

describe("the end of a charge", () => {
  it.each([
    ["PAID", "PAID", null, PERIOD_END],
    ["PAID", "CLOSED", null, PERIOD_END],
    ["DECLINED", "CLOSED", INSUFFICIENT_FUNDS, null],
    ["DECLINED", "CLOSED", "NO_CODE", null],
    ["DECLINED", "CLOSED", "CHALLENGE", null],
    ["NOT_TAKEN", "CLOSED", "82", null],
    ["NOT_TAKEN", "CLOSED", "HTTP_401", null],
    ["NOT_TAKEN", "CLOSED", "EXPIRED", null],
    ["UNANSWERED", "CLAIMED", "HTTP_400:1187", null],
    ["UNANSWERED", "UNCONFIRMED", "MISMATCH", null],
  ] as const)("is %s for the stage %s and the code %s", (end, stage, failureCode, deliveredAt) => {
    expect(chargeEndOf({ stage, failureCode, deliveredAt })).toBe(end);
  });
});

describe("the refusal in an error of Monobank", () => {
  const refusalWith = (details: Record<string, unknown>) =>
    rejectionOf(new InternalServerError("synthetic refusal", details));

  it("holds the status and a clean code of the bank", () => {
    expect(refusalWith({ status: 400, errCode: "1187" })).toEqual({
      status: 400,
      bankCode: "1187",
    });
    expect(refusalWith({ status: 400, errCode: "words of the bank" })).toEqual({
      status: 400,
      bankCode: "UNREADABLE_CODE",
    });
    expect(refusalWith({ status: 404, errCode: null })).toEqual({ status: 404, bankCode: null });
  });

  it("is none for an error of ours", () => {
    expect(refusalWith({ issues: [] })).toBeNull();
    expect(rejectionOf(new Error("synthetic failure"))).toBeNull();
    expect(isAccessRefused(new Error("synthetic failure"))).toBe(false);
  });
});

describe("a charge that fails late", () => {
  it("opens no grace for a later period that is over as well", async () => {
    const { stand, subscription } = await createSubscriber(ids, {
      endsAt: after(PERIOD_END, MS_PER_DAY),
    });
    const charge = await createInvoicedRenewal(stand);

    stand.clock.set(after(PERIOD_END, MS_PER_DAY + MS_PER_HOUR));
    failInvoice(charge.invoice, PERIOD_END, INSUFFICIENT_FUNDS);
    await settleByRead(stand, charge);

    expect(await readPurchase(charge.purchase.id)).toMatchObject({ stage: "CLOSED" });
    expect(await readRow(stand)).toEqual(subscription);
  });

  it("opens the grace when a person already had it", async () => {
    const { stand } = await createSubscriber(ids);
    const charge = await createInvoicedRenewal(stand, {
      stage: "UNCONFIRMED",
      failureCode: "NO_ANSWER",
    });

    stand.clock.advance(MS_PER_DAY);
    failInvoice(charge.invoice, PERIOD_END, INSUFFICIENT_FUNDS);
    await settleByMessage(stand, charge);

    expect(await readPurchase(charge.purchase.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: INSUFFICIENT_FUNDS,
    });
    expect(await readRow(stand)).toMatchObject({
      status: "PAST_DUE",
      graceEndsAt: after(stand.clock.now(), GRACE_MS),
    });
  });
});

describe("a message about the failure of a charge", () => {
  it("is settled by the reference while the invoice id is not stored", async () => {
    const { stand } = await createSubscriber(ids);
    const charge = await createInvoicedRenewal(stand, { isRefStored: false });

    failInvoice(charge.invoice, PERIOD_END, INSUFFICIENT_FUNDS);
    await settleByMessage(stand, charge);

    expect(await readPurchase(charge.purchase.id)).toMatchObject({ stage: "CLOSED" });
    expect(await readRow(stand)).toMatchObject({ status: "PAST_DUE" });
  });

  it("is passed over in silence when the record holds another invoice", async () => {
    const { stand, subscription } = await createSubscriber(ids);
    const charge = await createInvoicedRenewal(stand);
    const foreign = stand.payment.addInvoice(charge.invoice.input, "FAILED");

    await settleByMessage(stand, { ...charge, invoice: foreign });

    expect(stand.payment.calls).toEqual([]);
    expect(observers.reports).toEqual([]);
    expect(await readPurchase(charge.purchase.id)).toMatchObject({ stage: "CLAIMED" });
    expect(await readRow(stand)).toEqual(subscription);
  });
});

describe("an invoice that does not match its charge", () => {
  it("becomes a person's and is reported once by both doors", async () => {
    const { stand } = await createSubscriber(ids);
    const charge = await createInvoicedRenewal(stand);

    failInvoice(charge.invoice, PERIOD_END, INSUFFICIENT_FUNDS);
    charge.invoice.facts = { ...charge.invoice.facts, amountCents: 1 };
    await settleByMessage(stand, charge);
    await settleByRead(stand, charge);

    expect(await readPurchase(charge.purchase.id)).toMatchObject({
      stage: "UNCONFIRMED",
      failureCode: "MISMATCH",
    });
    expect(errorEventsOf(observers)).toEqual(["billing.webhook.mismatch"]);
  });
});

describe("a decline without a card", () => {
  const cardless = { subscription: { cardToken: null, nextChargeAt: null } };

  it("puts the next look a day ahead in the grace and changes nothing else", async () => {
    const { stand, subscription } = await createSubscriber(ids, { form: "in-grace", ...cardless });

    expect(await declineWithoutCard(subscription, stand.clock.now)).toBe(true);
    expect(await readRow(stand)).toEqual({
      ...subscription,
      nextChargeAt: after(stand.clock.now(), REPEAT_MS),
      updatedAt: expect.any(Date),
    });
  });

  it.each([
    ["a card arrived", { form: "due" }],
    ["he cancelled", { form: "cancelled", endsAt: PERIOD_END, ...cardless }],
    ["he paid by hand", { endsAt: after(PERIOD_END, MS_PER_MINUTE), ...cardless }],
  ] as const)("is none when meanwhile %s", async (_name, options) => {
    const { stand, subscription } = await createSubscriber(ids, options);

    expect(await declineWithoutCard(subscription, stand.clock.now)).toBe(false);
    expect(await readRow(stand)).toEqual(subscription);
    expect(observers.lines).toEqual([]);
  });
});

describe("a refusal noted on a charge", () => {
  it("is told once, also when the charge is given up later", async () => {
    const { stand } = await createSubscriber(ids);
    const charge = await createRenewalRecord(stand);
    const refusal = { status: 400, bankCode: null };

    expect(await noteRefusedCharge(charge, refusal)).toBe(true);
    expect(await noteRefusedCharge(charge, refusal)).toBe(false);
    expect(await readPurchase(charge.id)).toMatchObject({
      stage: "CLAIMED",
      failureCode: "HTTP_400",
    });

    expect(await closeUnfoundCharge(charge)).toBe(true);
    expect(await closeUnfoundCharge(charge)).toBe(false);
    expect(await readPurchase(charge.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: "NOT_FOUND",
    });
    expect(errorEventsOf(observers)).toEqual(["billing.renewal.refused"]);
  });
});
