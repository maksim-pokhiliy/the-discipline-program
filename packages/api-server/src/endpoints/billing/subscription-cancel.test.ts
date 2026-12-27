import { type Prisma, PurchaseStage, SubscriptionStatus } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import {
  answersOf,
  createClock,
  holdTransaction,
  outcomeOf,
  untilBlockedOrSettled,
} from "../../test/concurrency";
import {
  createPaidSubscription,
  createProductOnSale,
  createTestPurchase,
  readPurchase,
  readSubscription,
} from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const MS_PER_HOUR = 3_600_000;
const PARALLEL_CANCELS = 10;
const SUBSCRIPTIONS_TABLE = "app_subscriptions";

const PERIOD_START = new Date("2027-02-10T08:00:00.000Z");
const CANCELED_EARLIER = new Date("2027-02-20T08:00:00.000Z");
const MID_PERIOD = new Date("2027-02-25T08:00:00.000Z");
const PERIOD_END = new Date("2027-03-10T08:00:00.000Z");
const GRACE_ENDS_AT = new Date("2027-03-12T08:00:00.000Z");
const RENEWED_END = new Date("2027-04-07T08:00:00.000Z");
const CARD_TOKEN = "test-card-token-ciphertext";

const at = (instant: Date, shiftMs: number): Date => new Date(instant.getTime() + shiftMs);

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

type SubscriptionForm = Pick<
  Prisma.SubscriptionUncheckedCreateInput,
  "status" | "autoRenew" | "graceEndsAt" | "canceledAt" | "endedAt"
>;

const RENEWING: SubscriptionForm = { status: SubscriptionStatus.ACTIVE, autoRenew: true };
const ONE_OFF: SubscriptionForm = { status: SubscriptionStatus.ACTIVE, autoRenew: false };
const PAST_DUE: SubscriptionForm = {
  status: SubscriptionStatus.PAST_DUE,
  autoRenew: true,
  graceEndsAt: GRACE_ENDS_AT,
};
const PAST_DUE_WITHOUT_GRACE: SubscriptionForm = {
  status: SubscriptionStatus.PAST_DUE,
  autoRenew: true,
};
const CANCELED: SubscriptionForm = {
  status: SubscriptionStatus.CANCELED,
  autoRenew: true,
  canceledAt: CANCELED_EARLIER,
};
const EXPIRED: SubscriptionForm = {
  status: SubscriptionStatus.EXPIRED,
  autoRenew: true,
  endedAt: PERIOD_END,
};

const createRow = async (subscriptionForm: SubscriptionForm) => {
  const buyer = await createTrackedBuyer(ids);
  const onSale = await createProductOnSale(ids);
  const row = await createPaidSubscription(buyer.id, onSale, {
    currentPeriodStart: PERIOD_START,
    currentPeriodEnd: PERIOD_END,
    cardToken: CARD_TOKEN,
    ...subscriptionForm,
  });

  return { buyer, onSale, row };
};

const cancelAt = (now: Date, userId: string, subscriptionId: string) =>
  createBillingSubscriptionApi({ now: () => now }).cancel(userId, subscriptionId);

type WrittenCase = [
  name: string,
  stored: SubscriptionForm,
  now: Date,
  answer: Record<string, unknown>,
  written: Record<string, unknown>,
];

const canceledNow = (now: Date): Record<string, unknown> => ({
  status: "CANCELED",
  canceledAt: now,
  endedAt: null,
  graceEndsAt: null,
});

const closedNow = (now: Date): Record<string, unknown> => ({
  status: "EXPIRED",
  isAccessOpen: false,
  canCancel: false,
  canceledAt: now,
  endedAt: now,
  graceEndsAt: null,
});

const ended = (endedAt: Date, canceledAt: Date | null): Record<string, unknown> => ({
  status: "EXPIRED",
  canceledAt,
  endedAt,
  graceEndsAt: null,
});

const WRITTEN_CASES: WrittenCase[] = [
  [
    "keeps an auto-renewing one open to its end, a millisecond before that end",
    RENEWING,
    at(PERIOD_END, -1),
    { ...canceledNow(at(PERIOD_END, -1)), isAccessOpen: true, canCancel: false },
    canceledNow(at(PERIOD_END, -1)),
  ],
  [
    "closes an auto-renewing one at its period's end",
    RENEWING,
    PERIOD_END,
    closedNow(PERIOD_END),
    canceledNow(PERIOD_END),
  ],
  [
    "closes an auto-renewing one after its period's end as of the cancel",
    RENEWING,
    at(PERIOD_END, MS_PER_HOUR),
    closedNow(at(PERIOD_END, MS_PER_HOUR)),
    canceledNow(at(PERIOD_END, MS_PER_HOUR)),
  ],
  [
    "closes one in its grace, a millisecond before the grace ends",
    PAST_DUE,
    at(GRACE_ENDS_AT, -1),
    closedNow(at(GRACE_ENDS_AT, -1)),
    canceledNow(at(GRACE_ENDS_AT, -1)),
  ],
  [
    "ends one whose grace is over at the grace's end and not at the cancel",
    PAST_DUE,
    at(GRACE_ENDS_AT, MS_PER_HOUR),
    { ...ended(GRACE_ENDS_AT, null), isAccessOpen: false },
    ended(GRACE_ENDS_AT, null),
  ],
  [
    "ends one at the exact end of its grace",
    PAST_DUE,
    GRACE_ENDS_AT,
    { ...ended(GRACE_ENDS_AT, null), isAccessOpen: false },
    ended(GRACE_ENDS_AT, null),
  ],
  [
    "ends a past-due one without a grace",
    PAST_DUE_WITHOUT_GRACE,
    GRACE_ENDS_AT,
    { ...ended(GRACE_ENDS_AT, null), isAccessOpen: false },
    ended(GRACE_ENDS_AT, null),
  ],
  [
    "ends a one-off one at its period's end",
    ONE_OFF,
    PERIOD_END,
    { ...ended(PERIOD_END, null), isAccessOpen: false },
    ended(PERIOD_END, null),
  ],
  [
    "ends a cancelled one at its period's end and keeps the date of its cancel",
    CANCELED,
    PERIOD_END,
    { ...ended(PERIOD_END, CANCELED_EARLIER), isAccessOpen: false },
    ended(PERIOD_END, CANCELED_EARLIER),
  ],
];

const UNCHANGED_CASES: [name: string, SubscriptionForm, Date, Record<string, unknown>][] = [
  [
    "a cancelled one that is still open",
    CANCELED,
    at(PERIOD_END, -1),
    { status: "CANCELED", isAccessOpen: true, canceledAt: CANCELED_EARLIER, endedAt: null },
  ],
  [
    "an expired one",
    EXPIRED,
    GRACE_ENDS_AT,
    { status: "EXPIRED", isAccessOpen: false, canceledAt: null, endedAt: PERIOD_END },
  ],
];

describe("cancel, by the state of the row as of now", () => {
  it.each(WRITTEN_CASES)("%s", async (_name, stored, now, answer, written) => {
    const { buyer, onSale, row } = await createRow(stored);

    expect(await cancelAt(now, buyer.id, row.id)).toMatchObject({
      id: row.id,
      productId: onSale.product.id,
      productTitle: onSale.product.title,
      currentPeriodStart: PERIOD_START,
      currentPeriodEnd: PERIOD_END,
      ...answer,
    });
    expect(await readSubscription(row.id)).toMatchObject({
      ...written,
      cardToken: null,
      autoRenew: row.autoRenew,
      currentPeriodStart: PERIOD_START,
      currentPeriodEnd: PERIOD_END,
    });
  });

  it.each(UNCHANGED_CASES)("answers %s and writes nothing", async (_name, stored, now, answer) => {
    const { buyer, row } = await createRow(stored);

    expect(await cancelAt(now, buyer.id, row.id)).toMatchObject({ id: row.id, ...answer });
    expect(await readSubscription(row.id)).toEqual(row);
  });

  it("refuses a one-off one that is still open and writes nothing", async () => {
    const { buyer, row } = await createRow(ONE_OFF);

    expect(await outcomeOf(cancelAt(at(PERIOD_END, -1), buyer.id, row.id))).toMatchObject({
      kind: "refused",
      code: "ALREADY_EXISTS",
      statusCode: 409,
    });
    expect(await readSubscription(row.id)).toEqual(row);
  });
});

describe("cancel, repeated", () => {
  it.each([
    ["before the period's end", RENEWING, MID_PERIOD, "CANCELED"],
    ["in the grace", PAST_DUE, at(PERIOD_END, MS_PER_HOUR), "EXPIRED"],
  ])("answers the same status and dates %s", async (_name, stored, first, status) => {
    const { buyer, row } = await createRow(stored);
    const answered = await cancelAt(first, buyer.id, row.id);
    const repeated = await cancelAt(at(first, MS_PER_HOUR), buyer.id, row.id);

    expect(answered).toMatchObject({ status, canceledAt: first });
    expect(repeated).toEqual(answered);
    expect(await readSubscription(row.id)).toMatchObject({ canceledAt: first, cardToken: null });
  });

  it("stores one instant for ten parallel cancels, and all of them answer it", async () => {
    const { buyer, row } = await createRow(RENEWING);
    const clock = createClock(MID_PERIOD);
    const api = createBillingSubscriptionApi({
      now: () => {
        clock.advance(1);

        return clock.now();
      },
    });

    const outcomes = await Promise.all(
      Array.from({ length: PARALLEL_CANCELS }, () => outcomeOf(api.cancel(buyer.id, row.id))),
    );
    const { canceledAt } = await readSubscription(row.id);

    expect(canceledAt).not.toBeNull();
    expect(answersOf(outcomes).map((answer) => [answer.status, answer.canceledAt])).toEqual(
      Array.from({ length: PARALLEL_CANCELS }, () => ["CANCELED", canceledAt]),
    );
  });
});

describe("cancel, over a row that changes meanwhile", () => {
  it("cancels the renewed period and does not put the old one back", async () => {
    const { buyer, row } = await createRow(RENEWING);
    const now = at(PERIOD_END, MS_PER_HOUR);
    const renewal = await holdTransaction((tx) =>
      tx.subscription.update({
        where: { id: row.id },
        data: { currentPeriodStart: PERIOD_END, currentPeriodEnd: RENEWED_END },
      }),
    );
    const cancelling = cancelAt(now, buyer.id, row.id);

    await untilBlockedOrSettled(SUBSCRIPTIONS_TABLE, cancelling);
    await renewal.commit();

    expect(await cancelling).toMatchObject({
      status: "CANCELED",
      isAccessOpen: true,
      currentPeriodStart: PERIOD_END,
      currentPeriodEnd: RENEWED_END,
      canceledAt: now,
    });
    expect(await readSubscription(row.id)).toMatchObject({
      status: "CANCELED",
      currentPeriodStart: PERIOD_END,
      currentPeriodEnd: RENEWED_END,
      canceledAt: now,
      cardToken: null,
    });
  });
});

describe("cancel, what it must not touch", () => {
  it("answers another athlete's subscription and an unknown id with the same 404", async () => {
    const { row } = await createRow(RENEWING);
    const stranger = await createTrackedBuyer(ids);
    const unknownId = `c${crypto.randomUUID().replaceAll("-", "")}`;

    const foreign = await outcomeOf(cancelAt(MID_PERIOD, stranger.id, row.id));
    const unknown = await outcomeOf(cancelAt(MID_PERIOD, stranger.id, unknownId));

    expect(foreign).toMatchObject({ kind: "refused", code: "NOT_FOUND", statusCode: 404 });
    expect(unknown).toMatchObject({
      kind: "refused",
      code: "NOT_FOUND",
      statusCode: 404,
      message: foreign.kind === "refused" ? foreign.message : "",
    });
    expect(await readSubscription(row.id)).toEqual(row);
  });

  it("leaves his other subscriptions and their card tokens alone", async () => {
    const { buyer, row } = await createRow(RENEWING);
    const otherProduct = await createProductOnSale(ids);
    const other = await createPaidSubscription(buyer.id, otherProduct, {
      ...RENEWING,
      currentPeriodStart: PERIOD_START,
      currentPeriodEnd: PERIOD_END,
      cardToken: CARD_TOKEN,
    });

    await cancelAt(MID_PERIOD, buyer.id, row.id);

    expect(await readSubscription(row.id)).toMatchObject({ cardToken: null });
    expect(await readSubscription(other.id)).toEqual(other);
  });

  it("leaves a started purchase of the same product as it is", async () => {
    const { buyer, onSale, row } = await createRow(PAST_DUE);
    const now = at(PERIOD_END, MS_PER_HOUR);
    const providerRef = `test-invoice-${crypto.randomUUID()}`;
    const purchase = await createTestPurchase(buyer.id, onSale, at(now, -1_000), {
      stage: PurchaseStage.OPEN,
      kind: "PAY_NOW",
      providerRef,
      pageUrl: `https://pay.monobank.test/${providerRef}`,
    });

    await cancelAt(now, buyer.id, row.id);

    expect(await readSubscription(row.id)).toMatchObject({ status: "CANCELED" });
    expect(await readPurchase(purchase.id)).toEqual(purchase);
  });
});
