import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  failReads,
  listRenewalPayments,
  listRenewals,
  payCharges,
  readRow,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { failInvoice, payInvoice } from "../../test/fake-payment";
import { listOwedKinds } from "../../test/owed-email-reads";
import {
  challengeCharges,
  createInGrace,
  GRACE_OPENED_AT,
  invoiceOfLastCharge,
  openConfirmation,
  PAGE_HOUR_MS,
  PAID_ONWARDS_TO,
  periodOf,
  PROCESSING_409,
  REPEAT_AT,
  retry,
  retryOutcome,
  RETURN_ADDRESS,
  withoutUpdatedAt,
} from "../../test/own-charge-fixtures";
import { MS_PER_MINUTE, MS_PER_SECOND, type PurchaseStand } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const BANK_THINKS_MS = 7 * MS_PER_SECOND;

const createWaiting = async () => {
  const { stand } = await createInGrace(ids);
  const before = withoutUpdatedAt(await readRow(stand));
  const answer = await openConfirmation(stand);

  return { stand, before, answer, invoice: await invoiceOfLastCharge(stand) };
};

const expectPaidOnce = async (stand: PurchaseStand): Promise<void> => {
  expect((await listRenewalPayments(stand)).map(periodOf)).toEqual([
    { periodStart: GRACE_OPENED_AT, periodEnd: PAID_ONWARDS_TO },
  ]);
  expect(await readRow(stand)).toMatchObject({
    status: "ACTIVE",
    currentPeriodEnd: PAID_ONWARDS_TO,
    nextChargeAt: null,
  });
};

describe("an own attempt that the bank wants confirmed", () => {
  it.each(["PROCESSING", "AWAITING_PAYMENT"] as const)(
    "hands out the page of the bank for an hour from its reply: %s",
    async (status) => {
      const { stand } = await createInGrace(ids);
      const before = withoutUpdatedAt(await readRow(stand));

      challengeCharges(stand, status);
      stand.payment.hooks.beforeCharge = async () => stand.clock.advance(BANK_THINKS_MS);

      const answer = await retry(stand);
      const { pageUrl, input, providerRef } = await invoiceOfLastCharge(stand);
      const expiresAt = after(stand.clock.now(), PAGE_HOUR_MS);

      expect(answer).toEqual({ outcome: "CONFIRM", pageUrl, expiresAt });
      expect(input.redirectUrl).toBe(RETURN_ADDRESS);
      expect(await listRenewals(stand)).toMatchObject([
        { stage: "CLAIMED", startedBy: "ATHLETE", providerRef, pageUrl, expiresAt },
      ]);
      expect(withoutUpdatedAt(await readRow(stand))).toEqual(before);
      expect(await listOwedKinds(stand.buyer.id)).toEqual([]);
    },
  );

  it("hands back the same page and end within the hour, without a second charge", async () => {
    const { stand, answer } = await createWaiting();

    stand.clock.set(after(answer.expiresAt, -1));

    expect(await retry(stand)).toEqual(answer);
    expect(countCharges(stand)).toBe(1);
    expect(stand.payment.countCalls("removePurchase")).toBe(0);
  });

  it("charges anew at the end of the hour, after the old page was given up", async () => {
    const { stand, answer, invoice } = await createWaiting();

    stand.clock.set(answer.expiresAt);
    payCharges(stand);

    expect(await retry(stand)).toEqual({ outcome: "PAID" });
    expect(countCharges(stand)).toBe(2);
    expect(stand.payment.calls).toContainEqual({
      method: "removePurchase",
      subject: invoice.providerRef,
    });
    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLOSED", failureCode: "CHALLENGE" },
      { stage: "PAID" },
    ]);
    await expectPaidOnce(stand);
  });
});

describe("a confirmed page of an own attempt", () => {
  it("is applied by the message, and nothing is charged after it", async () => {
    const { stand, invoice } = await createWaiting();

    payCharges(stand);
    stand.clock.advance(MS_PER_MINUTE);
    payInvoice(invoice, stand.clock.now());
    await stand.webhook.receive(stand.payment.tell(invoice));
    await expectPaidOnce(stand);

    await runHourly(stand, 25);

    expect(countCharges(stand)).toBe(1);
    await expectPaidOnce(stand);
  });

  it("is found by the next run when the message is lost", async () => {
    const { stand, invoice } = await createWaiting();

    payInvoice(invoice, after(stand.clock.now(), MS_PER_MINUTE));
    stand.clock.advance(6 * MS_PER_MINUTE);
    await runOf(stand);

    await expectPaidOnce(stand);
    expect(countCharges(stand)).toBe(1);
  });

  it("is applied and not charged again by an attempt that comes at its end", async () => {
    const { stand, answer, invoice } = await createWaiting();

    payInvoice(invoice, after(answer.expiresAt, -MS_PER_SECOND));
    payCharges(stand);
    stand.clock.set(answer.expiresAt);

    expect(await retryOutcome(stand)).toMatchObject(PROCESSING_409);
    expect(countCharges(stand)).toBe(1);
    await expectPaidOnce(stand);
  });
});

describe("a page that was declined or left", () => {
  it("is closed by the message of the decline, and the automatic repeat keeps its hour", async () => {
    const { stand, before, invoice } = await createWaiting();

    stand.clock.advance(MS_PER_MINUTE);
    failInvoice(invoice, stand.clock.now(), DECLINED_BY_BANK);
    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLOSED", failureCode: DECLINED_BY_BANK },
    ]);
    expect(withoutUpdatedAt(await readRow(stand))).toEqual(before);
    expect(await listOwedKinds(stand.buyer.id)).toEqual([]);

    payCharges(stand);
    stand.clock.set(REPEAT_AT);
    await runOf(stand);
    expect(countCharges(stand)).toBe(2);
    await expectPaidOnce(stand);
  });

  it("is over after the hour, writes no email and holds the automatic repeat no longer", async () => {
    const { stand, before, answer } = await createWaiting();

    stand.clock.set(answer.expiresAt);
    await runOf(stand);

    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLOSED", failureCode: "CHALLENGE" },
    ]);
    expect(withoutUpdatedAt(await readRow(stand))).toEqual(before);
    expect(await listOwedKinds(stand.buyer.id)).toEqual([]);

    payCharges(stand);
    stand.clock.set(REPEAT_AT);
    await runOf(stand);
    expect(countCharges(stand)).toBe(2);
    await expectPaidOnce(stand);
  });

  it("lets no attempt through while the bank does not say how the old page ended", async () => {
    const { stand, answer } = await createWaiting();

    stand.clock.set(answer.expiresAt);
    payCharges(stand);
    failReads(stand, new TimeoutError("monobank did not answer in time"));

    expect(await retryOutcome(stand)).toMatchObject({ code: "TIMEOUT", statusCode: 504 });
    expect(countCharges(stand)).toBe(1);

    stand.payment.hooks.beforeFetch = undefined;

    expect(await retry(stand)).toEqual({ outcome: "PAID" });
    await expectPaidOnce(stand);
  });
});
