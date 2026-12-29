import { type Prisma } from "@prisma/client";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import { failInvoice, payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { type InvoicedPurchase, listTransactions } from "../../test/payment-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE, PURCHASE_NOW } from "../../test/purchase-stand";
import {
  after,
  createInvoicedRenewal,
  createSecondCover,
  createSubscriber,
  GRACE_MS,
  NEXT_PERIOD_END,
  PERIOD_END,
  REPEAT_MS,
  type RenewingOptions,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { SETTLEMENT_DOORS, settleByRead } from "../../test/settlement-doors";
import { readPurchase, readSubscription } from "../../test/storefront-fixtures";

const INSUFFICIENT_FUNDS = "59";
const NOT_BY_CARD = "billing.renewal.not_by_card";
const FAILED_AT = after(PERIOD_END, MS_PER_MINUTE);
const DECLINED_AT = after(PERIOD_END, 3 * MS_PER_MINUTE);

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

type Charged = Subscriber & { charge: InvoicedPurchase };

const createCharged = async (options: RenewingOptions = {}): Promise<Charged> => {
  const subscriber = await createSubscriber(ids, options);
  const charge = await createInvoicedRenewal(subscriber.stand);

  subscriber.stand.clock.set(DECLINED_AT);

  return { ...subscriber, charge };
};

const errorsOf = ({ lines, reports }: BillingObservers) => ({
  lines: lines.filter(({ level }) => level === "error").length,
  reports: reports.length,
});

const DECLINES = SETTLEMENT_DOORS.flatMap(([door, settle]) => [
  { door, settle, code: INSUFFICIENT_FUNDS, stored: INSUFFICIENT_FUNDS },
  { door, settle, code: null, stored: "NO_CODE" },
]);

describe("a charge that the card refused", () => {
  it.each(DECLINES)(
    "opens the grace of a due row, $door, the code $code",
    async ({ settle, code, stored }) => {
      const { stand, subscription, charge } = await createCharged({
        subscription: { nextChargeAt: after(PERIOD_END, REPEAT_MS) },
      });

      failInvoice(charge.invoice, FAILED_AT, code);
      await settle(stand, charge);

      expect(await readSubscription(subscription.id)).toMatchObject({
        status: "PAST_DUE",
        autoRenew: true,
        cardToken: subscription.cardToken,
        currentPeriodEnd: PERIOD_END,
        graceEndsAt: after(DECLINED_AT, GRACE_MS),
        nextChargeAt: after(DECLINED_AT, REPEAT_MS),
      });
      expect(await readPurchase(charge.purchase.id)).toMatchObject({
        stage: "CLOSED",
        failureCode: stored,
      });
      expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    },
  );

  it("opens the grace at the very end of the period", async () => {
    const { stand, subscription, charge } = await createCharged();

    stand.clock.set(PERIOD_END);
    failInvoice(charge.invoice, PERIOD_END, INSUFFICIENT_FUNDS);
    await settleByRead(stand, charge);

    expect(await readSubscription(subscription.id)).toMatchObject({
      status: "PAST_DUE",
      graceEndsAt: after(PERIOD_END, GRACE_MS),
      nextChargeAt: after(PERIOD_END, REPEAT_MS),
    });
  });

  it.each([
    ["moves the enrollment to a cover that ends after the grace", 1, "cover"],
    ["leaves the enrollment when the cover ends in the grace", -1, "row"],
  ] as const)("%s", async (_name, shiftMs, winner) => {
    const { stand, subscription, enrollments, charge } = await createCharged();
    const cover = await createSecondCover(ids, stand, {
      currentPeriodEnd: after(DECLINED_AT, GRACE_MS + shiftMs),
    });

    failInvoice(charge.invoice, FAILED_AT, INSUFFICIENT_FUNDS);
    await settleByRead(stand, charge);

    const { subscriptionId } = await cleanupRaw.planEnrollment.findUniqueOrThrow({
      where: { id: enrollments[0]?.id ?? "" },
    });

    expect(await readPurchase(charge.purchase.id)).toMatchObject({ stage: "CLOSED" });
    expect(subscriptionId).toBe({ row: subscription, cover: cover.subscription }[winner].id);
  });
});

type RowOverrides = Partial<Prisma.SubscriptionUncheckedCreateInput>;

const KEPT_ROWS: [name: string, options: RenewingOptions][] = [
  ["in its grace", { form: "in-grace" }],
  ["cancelled during the call", { form: "cancelled", endsAt: PERIOD_END }],
  ["expired", { form: "expired" }],
  [
    "paid by hand past that period",
    {
      subscription: {
        currentPeriodStart: PERIOD_END,
        currentPeriodEnd: NEXT_PERIOD_END,
      } satisfies RowOverrides,
    },
  ],
];

describe("a refusal by the card that finds the row", () => {
  it.each(KEPT_ROWS)("%s closes the record and leaves the row", async (_name, options) => {
    const { stand, subscription, charge } = await createCharged(options);

    failInvoice(charge.invoice, FAILED_AT, INSUFFICIENT_FUNDS);
    await settleByRead(stand, charge);

    expect(await readPurchase(charge.purchase.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: INSUFFICIENT_FUNDS,
    });
    expect(await readSubscription(subscription.id)).toEqual({
      ...subscription,
      updatedAt: expect.any(Date),
    });
  });
});

const NOT_BY_CARD_CASES = SETTLEMENT_DOORS.flatMap(([door, settle]) => [
  { door, settle, what: "of the merchant's set-up", code: "1054" },
  { door, settle, what: "that stands in both lists", code: "82" },
  { door, settle, what: "that no list holds", code: "424242" },
]);

describe("a charge that failed for another reason than the card", () => {
  it.each(NOT_BY_CARD_CASES)(
    "leaves the row and tells of it once, $door, a code $what",
    async ({ settle, code }) => {
      const { stand, subscription, charge } = await createCharged();
      const observers = observeBilling();

      failInvoice(charge.invoice, FAILED_AT, code);
      await settle(stand, charge);

      expect(await readPurchase(charge.purchase.id)).toMatchObject({
        stage: "CLOSED",
        failureCode: code,
      });
      expect(await readSubscription(subscription.id)).toEqual(subscription);
      expect(errorsOf(observers)).toEqual({ lines: 1, reports: 1 });

      const [line] = observers.linesOf(NOT_BY_CARD);

      expect(textOf(line)).toContain(charge.purchase.id);
      expect(textOf(line)).toMatch(new RegExp(`\\b${code}\\b`));
    },
  );
});

describe("a charge that expired at Monobank", () => {
  it("is closed as not taken, leaves the row and is told once", async () => {
    const { stand, subscription, charge } = await createCharged();
    const observers = observeBilling();

    charge.invoice.status = "EXPIRED";
    await settleByRead(stand, charge);

    expect(await readPurchase(charge.purchase.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: "EXPIRED",
    });
    expect(await readSubscription(subscription.id)).toEqual(subscription);
    expect(errorsOf(observers)).toEqual({ lines: 1, reports: 1 });
    expect(textOf(observers.reports)).toContain(charge.purchase.id);
  });
});

const LATE_CASES = SETTLEMENT_DOORS.flatMap(([door, settle]) => [
  { door, settle, stage: "CLOSED", failureCode: INSUFFICIENT_FUNDS } as const,
  { door, settle, stage: "UNCONFIRMED", failureCode: "NO_ANSWER" } as const,
]);

describe("a success that comes after the charge was given up", () => {
  it.each(LATE_CASES)("is applied: $stage, $door", async ({ settle, stage, failureCode }) => {
    const { stand, subscription } = await createSubscriber(ids, {
      form: "in-grace",
      endsAt: after(PURCHASE_NOW, -MS_PER_HOUR),
    });
    const charge = await createInvoicedRenewal(stand, { stage, failureCode });
    const nextEnd = new Date("2027-04-07T10:00:00.000Z");

    payInvoice(charge.invoice, stand.clock.now());
    await settle(stand, charge);

    expect(await readPurchase(charge.purchase.id)).toMatchObject({ stage: "PAID" });
    expect(await listTransactions(stand.buyer.id)).toMatchObject([
      { kind: "INITIAL" },
      { kind: "RENEWAL", periodEnd: nextEnd },
    ]);
    expect(await readSubscription(subscription.id)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      graceEndsAt: null,
      currentPeriodEnd: nextEnd,
    });
  });
});
