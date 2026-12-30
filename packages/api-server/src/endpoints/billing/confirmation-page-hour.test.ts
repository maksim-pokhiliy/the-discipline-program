import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  failReads,
  listRenewalPayments,
  payCharges,
  readRow,
  renew,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import {
  createConfirmationPage,
  createInGrace,
  createOwnRecord,
  GRACE_ENDS_AT,
  PAGE_HOUR_MS,
  PAID_ONWARDS_TO,
  REPEAT_AT,
} from "../../test/own-charge-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { after, CHARGE_LIFE_MS } from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";

const HALF_AN_HOUR = 30 * MS_PER_MINUTE;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const openPageAround = async (instant: Date) => {
  const { stand } = await createInGrace(ids);

  stand.clock.set(after(instant, -HALF_AN_HOUR));

  const { purchase } = await createConfirmationPage(stand, { endsInMs: PAGE_HOUR_MS });

  return { stand, purchase, pageEndsAt: purchase.expiresAt };
};

const SILENT = new TimeoutError("monobank did not answer in time");

describe("the end of the grace under an open confirmation page", () => {
  it.each<[string, (stand: PurchaseStand) => void]>([
    ["answers that it still waits", () => undefined],
    ["answers nothing", (stand) => failReads(stand, SILENT)],
  ])("comes at the stored end of the page when the bank %s", async (_name, setBank) => {
    const { stand, pageEndsAt } = await openPageAround(GRACE_ENDS_AT);

    setBank(stand);
    stand.clock.set(after(pageEndsAt, -1));

    expect(await runOf(stand)).toMatchObject({ ended: 0 });
    expect(await readRow(stand)).toMatchObject({ status: "PAST_DUE" });

    stand.clock.set(pageEndsAt);

    expect(await runOf(stand)).toMatchObject({ ended: 1 });
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", endedAt: GRACE_ENDS_AT });
    expect(countCharges(stand)).toBe(0);
  });
});

describe("the automatic repeat under an open confirmation page", () => {
  it("waits with its date untouched and is made by the run at the stored end", async () => {
    const { stand, purchase, pageEndsAt } = await openPageAround(REPEAT_AT);

    payCharges(stand);
    stand.clock.set(after(pageEndsAt, -1));
    await runOf(stand);

    expect(countCharges(stand)).toBe(0);
    expect(await readRow(stand)).toMatchObject({ status: "PAST_DUE", nextChargeAt: REPEAT_AT });
    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "CLAIMED",
      expiresAt: pageEndsAt,
    });

    stand.clock.set(pageEndsAt);
    await runOf(stand);

    expect(countCharges(stand)).toBe(1);
    expect(await listRenewalPayments(stand)).toHaveLength(1);
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      currentPeriodEnd: PAID_ONWARDS_TO,
      nextChargeAt: null,
    });
  });

  it("removes and reads the page before it charges when no question came to it", async () => {
    const { stand, purchase, pageEndsAt } = await openPageAround(REPEAT_AT);

    payCharges(stand);
    stand.clock.set(pageEndsAt);

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    expect(stand.payment.calls.slice(0, 3)).toMatchObject([
      { method: "removePurchase", subject: purchase.providerRef },
      { method: "fetchPurchase", subject: purchase.providerRef },
      { method: "chargeStoredCard" },
    ]);
    expect(countCharges(stand)).toBe(1);
    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: "CHALLENGE",
    });
  });

  it("is made once the bank answers about the page, and not before", async () => {
    const { stand, pageEndsAt } = await openPageAround(REPEAT_AT);

    payCharges(stand);
    failReads(stand, SILENT);
    stand.clock.set(pageEndsAt);
    await renew(stand);

    expect(countCharges(stand)).toBe(0);
    expect(stand.payment.countCalls("removePurchase")).toBe(1);

    stand.payment.hooks.beforeFetch = undefined;
    await runHourly(stand, 1);

    expect(countCharges(stand)).toBe(1);
    expect(await listRenewalPayments(stand)).toHaveLength(1);
  });
});

describe("the automatic repeat beside a charge without an answer", () => {
  it.each([
    ["a minute", MS_PER_MINUTE],
    ["three hours", 3 * MS_PER_HOUR],
  ])("is not made and keeps its date: the athlete's of %s ago", async (_name, ageMs) => {
    const { stand } = await createInGrace(ids);

    payCharges(stand);
    stand.clock.set(REPEAT_AT);
    await createOwnRecord(stand, "CLAIMED", { ageMs });
    await runOf(stand);

    expect(await readRow(stand)).toMatchObject({ status: "PAST_DUE", nextChargeAt: REPEAT_AT });
    expect(countCharges(stand)).toBe(0);
  });

  it("is put off by half an hour: the run's", async () => {
    const { stand } = await createInGrace(ids);

    payCharges(stand);
    stand.clock.set(REPEAT_AT);
    await createOwnRecord(stand, "CLAIMED", { ageMs: MS_PER_MINUTE, startedBy: "RUN" });
    await runOf(stand);

    expect(await readRow(stand)).toMatchObject({ nextChargeAt: after(REPEAT_AT, HALF_AN_HOUR) });
    expect(countCharges(stand)).toBe(0);
  });
});

describe("an attempt of the athlete that the bank never answered", () => {
  const createUnanswered = async () => {
    const { stand } = await createInGrace(ids);

    stand.clock.set(after(GRACE_ENDS_AT, -MS_PER_MINUTE));

    return { stand, attempt: await createOwnRecord(stand, "CLAIMED") };
  };

  it("holds the end of the grace for a day and is then closed as not found", async () => {
    const { stand, attempt } = await createUnanswered();
    const hoursOfADay = CHARGE_LIFE_MS / MS_PER_HOUR;

    await runHourly(stand, hoursOfADay - 1);

    expect(await readRow(stand)).toMatchObject({ status: "PAST_DUE" });
    expect(await readPurchase(attempt.id)).toMatchObject({ stage: "CLAIMED" });

    await runHourly(stand, 2);

    expect(await readPurchase(attempt.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: "NOT_FOUND",
    });
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", endedAt: GRACE_ENDS_AT });
  });

  it("is left to a person after a day when the statement cannot answer for it", async () => {
    const { stand, attempt } = await createUnanswered();

    stand.payment.hooks.onList = async () => [{ providerRef: "test-of-nobody", reference: null }];
    stand.clock.advance(CHARGE_LIFE_MS);
    await runOf(stand);

    expect(await readPurchase(attempt.id)).toMatchObject({ stage: "UNCONFIRMED" });
  });

  it("is asked about from its fifth minute on", async () => {
    const { stand } = await createUnanswered();

    stand.clock.advance(5 * MS_PER_MINUTE - 1);
    await runOf(stand);
    expect(stand.payment.countCalls("listPayments")).toBe(0);

    stand.clock.advance(1);
    await runOf(stand);
    expect(stand.payment.countCalls("listPayments")).toBe(1);
  });
});
