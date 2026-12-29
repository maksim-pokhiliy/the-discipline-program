import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import {
  jsonResponse,
  RESERVED_CHARACTER_CARD_TOKEN,
} from "../../infrastructure/payment/__fixtures__/monobank-fixtures";
import type { ChargeStoredCardInput } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import {
  answerChargesWith,
  CONFIGURATION_REFUSALS,
  countCharges,
  declineCharges,
  errorEventsOf,
  failCharges,
  failReads,
  listRenewals,
  OUTAGES,
  payCharges,
  readRow,
  REJECTION,
  renew,
  UNREADABLE_ANSWER,
  withoutPause,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { storedCardOf } from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_DAY, type PurchaseStand } from "../../test/purchase-stand";
import {
  after,
  createPaidRenewal,
  createSubscriber,
  GRACE_MS,
  PERIOD_END,
  REPEAT_MS,
  type RowForm,
} from "../../test/renewal-fixtures";
import { createPaidSubscription } from "../../test/storefront-fixtures";

import { decryptCardToken, encryptCardToken } from "./card-token-cipher";

const FRESH_CARD = "synthetic-card-token-02";
const FOUR_WEEKS_MS = 28 * MS_PER_DAY;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createCardless = (form: RowForm = "due") =>
  createSubscriber(ids, { form, subscription: { cardToken: null } });

const expectDeclinedWithoutCall = async (stand: PurchaseStand): Promise<void> => {
  const declinedAt = stand.clock.now();

  expect(await renew(stand)).toEqual({ kind: "DECLINED" });
  expect(await readRow(stand)).toMatchObject({
    status: "PAST_DUE",
    graceEndsAt: after(declinedAt, GRACE_MS),
    nextChargeAt: after(declinedAt, REPEAT_MS),
  });
  expect(countCharges(stand)).toBe(0);
  expect(await listRenewals(stand)).toEqual([]);

  const warnings = observers.lines.filter(({ level }) => level === "warn");

  expect(textOf(warnings)).toContain("CARD_MISSING");
};

describe("a due row without a card", () => {
  it.each<[string, RowForm]>([
    ["an open row", "due"],
    ["a row in the grace", "in-grace"],
  ])("is charged in the same call when Monobank now shows one: %s", async (_name, form) => {
    const { stand, invoice, transaction } = await createCardless(form);
    const inputs: ChargeStoredCardInput[] = [];

    payInvoice(invoice, transaction.paidAt ?? PERIOD_END, storedCardOf(stand.buyer.id, FRESH_CARD));
    payCharges(stand);
    stand.payment.hooks.beforeCharge = async (input) => {
      inputs.push(input);
    };

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    expect(inputs).toMatchObject([{ cardToken: FRESH_CARD }]);

    const { status, cardToken } = await readRow(stand);

    expect(status).toBe("ACTIVE");
    expect(decryptCardToken(cardToken ?? "", stand.buyer.id)).toBe(FRESH_CARD);
  });

  it("goes the way of a decline when Monobank shows none", async () => {
    const { stand } = await createCardless();

    payCharges(stand);

    await expectDeclinedWithoutCall(stand);
    expect(stand.payment.countCalls("fetchPurchase")).toBe(1);
  });

  it("goes the way of a decline when only a renewal was paid and there is no page to ask", async () => {
    const stand = await createPurchaseStand(ids);
    const periodStart = after(PERIOD_END, -FOUR_WEEKS_MS);
    const { id } = await createPaidSubscription(stand.buyer.id, stand.onSale, {
      autoRenew: true,
      currentPeriodStart: periodStart,
      currentPeriodEnd: PERIOD_END,
    });

    await createPaidRenewal(stand, id, {
      paidAt: periodStart,
      periodStart,
      periodEnd: PERIOD_END,
    });
    payCharges(stand);

    const declinedAt = stand.clock.now();

    expect(await renew(stand)).toEqual({ kind: "DECLINED" });
    expect(await readRow(stand)).toMatchObject({
      status: "PAST_DUE",
      graceEndsAt: after(declinedAt, GRACE_MS),
    });
    expect(countCharges(stand)).toBe(0);
    expect(await listRenewals(stand)).toMatchObject([{ stage: "PAID" }]);
  });

  it("goes the way of a decline when Monobank rejects the read of the page", async () => {
    const { stand } = await createCardless();

    payCharges(stand);
    failReads(stand, await REJECTION[1]());

    await expectDeclinedWithoutCall(stand);
  });

  it.each<[string, RowForm]>([
    ["an open row", "due"],
    ["a row in the grace", "in-grace"],
  ])("is asked about again a day later when nobody can read the page: %s", async (_name, form) => {
    const { stand, subscription, purchase } = await createCardless(form);
    const before = await readRow(stand);

    payCharges(stand);
    failReads(stand, await UNREADABLE_ANSWER[1]());

    expect(await renew(stand)).toEqual({
      kind: "NOT_CHARGED",
      reason: "NO_ANSWER_ABOUT_CARD",
    });

    const row = await readRow(stand);

    expect(withoutPause(row)).toEqual(withoutPause(before));
    expect(row.nextChargeAt).toEqual(after(stand.clock.now(), MS_PER_DAY));
    expect(countCharges(stand)).toBe(0);
    expect(await listRenewals(stand)).toEqual([]);
    expect(errorEventsOf(observers)).toHaveLength(1);

    const told = textOf(observers.lines.filter(({ level }) => level === "error"));

    expect([subscription.id, purchase.id].filter((id) => told.includes(id))).not.toEqual([]);
  });

  it.each([...OUTAGES, ...CONFIGURATION_REFUSALS])(
    "is left as it was when the read of the page meets %s",
    async (_name, toError) => {
      const { stand } = await createCardless();
      const before = await readRow(stand);

      payCharges(stand);
      failReads(stand, await toError());

      expect(await renew(stand)).toEqual({
        kind: "NOT_CHARGED",
        reason: "NO_ANSWER_ABOUT_CARD",
      });
      expect(await readRow(stand)).toEqual(before);
      expect(countCharges(stand)).toBe(0);
      expect(await listRenewals(stand)).toEqual([]);
    },
  );
});

const ANSWERS: [string, string, (stand: PurchaseStand) => void][] = [
  ["paid", "PAID", payCharges],
  ["declined", "DECLINED", (stand) => declineCharges(stand)],
  ["unanswered", "UNANSWERED", (stand) => failCharges(stand, new TimeoutError())],
  [
    "refused with the card in the answer",
    "UNANSWERED",
    (stand) =>
      answerChargesWith(stand, async () =>
        jsonResponse(400, {
          errCode: "1001",
          errText: `card ${RESERVED_CHARACTER_CARD_TOKEN} is refused`,
        }),
      ),
  ],
];

describe("the plaintext of a card", () => {
  it.each(ANSWERS)("is told nowhere when the charge is %s", async (_name, kind, answer) => {
    const { stand, subscription } = await createSubscriber(ids);

    await cleanupRaw.subscription.update({
      where: { id: subscription.id },
      data: { cardToken: encryptCardToken(RESERVED_CHARACTER_CARD_TOKEN, stand.buyer.id) },
    });
    answer(stand);

    const outcome = await renew(stand);

    expect(outcome).toEqual({ kind });
    expect(countCharges(stand)).toBe(1);

    const { lines, reports } = observers;
    const told = textOf({ lines, reports, outcome, records: await listRenewals(stand) });

    expect(told).not.toContain(RESERVED_CHARACTER_CARD_TOKEN);
    expect(told).not.toContain(encodeURIComponent(RESERVED_CHARACTER_CARD_TOKEN));
  });
});
