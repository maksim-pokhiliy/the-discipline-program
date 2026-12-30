import { type Prisma, type SubscriptionStatus } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import {
  type AthleteSubscription,
  SubscriptionClosedReason,
} from "@repo/contracts/billing/subscription";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestPrice,
  createTestSubscription,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import {
  createPaidSubscription,
  createPlanOnSale,
  createProductOnSale,
  readSubscription,
} from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const MS_PER_DAY = 86_400_000;
const NOW = new Date("2027-03-10T12:00:00.000Z");
const PERIOD_START = new Date("2027-02-20T08:00:00.000Z");
const OPEN_END = new Date("2027-03-20T08:00:00.000Z");
const PAST_END = new Date("2027-03-09T08:00:00.000Z");
const OPEN_GRACE_END = new Date("2027-03-11T08:00:00.000Z");
const PAST_GRACE_END = new Date("2027-03-10T08:00:00.000Z");
const CANCELED_BEFORE_THE_END = new Date("2027-03-01T08:00:00.000Z");
const CANCELED_IN_THE_GRACE = new Date("2027-03-09T20:00:00.000Z");

const ids = createBillingFixtureIds();
const api = createBillingSubscriptionApi({ now: () => NOW });

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const listOne = async (userId: string): Promise<AthleteSubscription> => {
  const { subscriptions } = await api.list(userId);

  expect(subscriptions).toHaveLength(1);

  const [subscription] = subscriptions;

  if (subscription === undefined) {
    throw new Error("the list is empty");
  }

  return subscription;
};

type SubscriptionForm = Pick<
  Prisma.SubscriptionUncheckedCreateInput,
  | "status"
  | "autoRenew"
  | "currentPeriodStart"
  | "currentPeriodEnd"
  | "graceEndsAt"
  | "canceledAt"
  | "endedAt"
>;

const form = (
  status: SubscriptionStatus,
  currentPeriodEnd: Date,
  overrides: Partial<SubscriptionForm> = {},
): SubscriptionForm => ({
  status,
  autoRenew: true,
  currentPeriodStart: PERIOD_START,
  currentPeriodEnd,
  graceEndsAt: null,
  canceledAt: null,
  endedAt: null,
  ...overrides,
});

type StateAnswer = Pick<
  AthleteSubscription,
  | "status"
  | "isAccessOpen"
  | "canCancel"
  | "canPay"
  | "canRetryCharge"
  | "retriesLeft"
  | "graceEndsAt"
  | "canceledAt"
  | "endedAt"
  | "closedReason"
>;

type FormCase = [name: string, stored: SubscriptionForm, answer: Record<string, unknown>];

const answerOf = (
  status: string,
  [isAccessOpen, canCancel, canPay]: [boolean, boolean, boolean],
  rest: Partial<Omit<StateAnswer, "status" | "isAccessOpen" | "canCancel" | "canPay">> = {},
): Record<string, unknown> => ({
  status,
  isAccessOpen,
  canCancel,
  canPay,
  canRetryCharge: false,
  retriesLeft: 0,
  graceEndsAt: null,
  canceledAt: null,
  endedAt: null,
  closedReason: null,
  ...rest,
});

const FORM_CASES: FormCase[] = [
  [
    "an auto-renewing one before its end",
    form("ACTIVE", OPEN_END),
    answerOf("ACTIVE", [true, true, false]),
  ],
  [
    "an auto-renewing one past its end",
    form("ACTIVE", PAST_END),
    answerOf("ACTIVE", [true, true, false]),
  ],
  [
    "one in its grace, whose charge failed and who can pay by its end",
    form("PAST_DUE", PAST_END, { graceEndsAt: OPEN_GRACE_END }),
    answerOf("PAST_DUE", [true, true, true], { graceEndsAt: OPEN_GRACE_END, retriesLeft: 5 }),
  ],
  [
    "one whose grace is over",
    form("PAST_DUE", PAST_END, { graceEndsAt: PAST_GRACE_END }),
    answerOf("EXPIRED", [false, false, true], {
      endedAt: PAST_GRACE_END,
      closedReason: SubscriptionClosedReason.PAYMENT_FAILED,
    }),
  ],
  [
    "a past-due one without a grace",
    form("PAST_DUE", PAST_END),
    answerOf("EXPIRED", [false, false, true], {
      endedAt: NOW,
      closedReason: SubscriptionClosedReason.PAYMENT_FAILED,
    }),
  ],
  [
    "a one-off one before its end",
    form("ACTIVE", OPEN_END, { autoRenew: false }),
    answerOf("ACTIVE", [true, false, true]),
  ],
  [
    "a one-off one past its end",
    form("ACTIVE", PAST_END, { autoRenew: false }),
    answerOf("EXPIRED", [false, false, true], {
      endedAt: PAST_END,
      closedReason: SubscriptionClosedReason.PERIOD_ENDED,
    }),
  ],
  [
    "a cancelled one before its end",
    form("CANCELED", OPEN_END, { canceledAt: CANCELED_BEFORE_THE_END }),
    answerOf("CANCELED", [true, false, true], { canceledAt: CANCELED_BEFORE_THE_END }),
  ],
  [
    "a cancelled one past its end",
    form("CANCELED", PAST_END, { canceledAt: CANCELED_BEFORE_THE_END }),
    answerOf("EXPIRED", [false, false, true], {
      canceledAt: CANCELED_BEFORE_THE_END,
      endedAt: PAST_END,
      closedReason: SubscriptionClosedReason.CANCELED,
    }),
  ],
  [
    "one cancelled in its grace",
    form("CANCELED", PAST_END, { canceledAt: CANCELED_IN_THE_GRACE }),
    answerOf("EXPIRED", [false, false, true], {
      canceledAt: CANCELED_IN_THE_GRACE,
      endedAt: CANCELED_IN_THE_GRACE,
      closedReason: SubscriptionClosedReason.CANCELED,
    }),
  ],
  [
    "an expired one",
    form("EXPIRED", PAST_END, { endedAt: PAST_END }),
    answerOf("EXPIRED", [false, false, true], {
      endedAt: PAST_END,
      closedReason: SubscriptionClosedReason.PAYMENT_FAILED,
    }),
  ],
];

describe("my subscriptions, whose they are", () => {
  it("are empty for an athlete without one", async () => {
    const buyer = await createTrackedBuyer(ids);

    await expect(api.list(buyer.id)).resolves.toEqual({ subscriptions: [] });
  });

  it("are each athlete's own, newest first", async () => {
    const buyer = await createTrackedBuyer(ids);
    const otherBuyer = await createTrackedBuyer(ids);
    const plan = await createPlanOnSale(ids);
    const middle = await createProductOnSale(ids, { plans: [plan] });
    const oldest = await createProductOnSale(ids, { plans: [plan] });
    const newest = await createProductOnSale(ids, { plans: [plan] });
    const bought = (daysAgo: number): SubscriptionForm & { createdAt: Date } => ({
      ...form("ACTIVE", OPEN_END),
      createdAt: new Date(NOW.getTime() - daysAgo * MS_PER_DAY),
    });

    const middleRow = await createPaidSubscription(buyer.id, middle, bought(2));
    const oldestRow = await createPaidSubscription(buyer.id, oldest, bought(3));
    const newestRow = await createPaidSubscription(buyer.id, newest, bought(1));
    const otherRow = await createPaidSubscription(otherBuyer.id, middle, bought(0));

    const mine = await api.list(buyer.id);
    const others = await api.list(otherBuyer.id);

    expect(mine.subscriptions.map(({ id }) => id)).toEqual([
      newestRow.id,
      middleRow.id,
      oldestRow.id,
    ]);
    expect(others.subscriptions.map(({ id }) => id)).toEqual([otherRow.id]);
  });
});

describe("my subscriptions, the state as of now", () => {
  it.each(FORM_CASES)("tells %s and writes nothing", async (_name, stored, answer) => {
    const buyer = await createTrackedBuyer(ids);
    const onSale = await createProductOnSale(ids);
    const row = await createPaidSubscription(buyer.id, onSale, stored);

    expect(await listOne(buyer.id)).toEqual({
      id: row.id,
      productId: onSale.product.id,
      productTitle: onSale.product.title,
      autoRenew: stored.autoRenew,
      currentPeriodStart: PERIOD_START,
      currentPeriodEnd: stored.currentPeriodEnd,
      currentPrice: {
        id: onSale.price.id,
        amountCents: onSale.price.amountCents,
        currency: "UAH",
        periodCount: 4,
        periodUnit: "WEEK",
        isAutoRenewOffered: true,
      },
      enrolledPlanIds: [],
      ...answer,
    });
    expect(await readSubscription(row.id)).toEqual(row);
  });
});

describe("my subscriptions, the current price", () => {
  it("is his own active price with the amount it was edited to", async () => {
    const buyer = await createTrackedBuyer(ids);
    const onSale = await createProductOnSale(ids);

    await createPaidSubscription(buyer.id, onSale, form("ACTIVE", OPEN_END));
    await createTestPrice(onSale.product.id, { amountCents: 1_000 });
    await cleanupRaw.price.update({
      where: { id: onSale.price.id },
      data: { amountCents: 155_500, periodCount: 1, periodUnit: "MONTH", autoRenew: false },
    });

    expect((await listOne(buyer.id)).currentPrice).toEqual({
      id: onSale.price.id,
      amountCents: 155_500,
      currency: "UAH",
      periodCount: 1,
      periodUnit: "MONTH",
      isAutoRenewOffered: false,
    });
  });

  it("is the product's active price with the lowest id for a manual grant without one", async () => {
    const buyer = await createTrackedBuyer(ids);
    const suffix = crypto.randomUUID().replaceAll("-", "");
    const higher = await createProductOnSale(ids, { price: { id: `cz${suffix}` } });
    const lower = await createTestPrice(higher.product.id, { id: `ca${suffix}` });

    await createTestPrice(higher.product.id, { id: `c0${suffix}`, isActive: false });
    await createTestSubscription(
      buyer.id,
      higher.product.id,
      form("ACTIVE", OPEN_END, { autoRenew: false }),
    );

    expect((await listOne(buyer.id)).currentPrice?.id).toBe(lower.id);
  });

  it("is the product's other active price rather than his own inactive one", async () => {
    const buyer = await createTrackedBuyer(ids);
    const onSale = await createProductOnSale(ids, { price: { isActive: false } });
    const active = await createTestPrice(onSale.product.id, { amountCents: 200_000 });

    await createPaidSubscription(buyer.id, onSale, form("ACTIVE", OPEN_END, { autoRenew: false }));

    expect(await listOne(buyer.id)).toMatchObject({
      currentPrice: { id: active.id, amountCents: 200_000 },
      canPay: true,
    });
  });

  it("is his own inactive price when the product has no active one, and he cannot pay it", async () => {
    const buyer = await createTrackedBuyer(ids);
    const onSale = await createProductOnSale(ids, { price: { isActive: false } });

    await createPaidSubscription(buyer.id, onSale, form("ACTIVE", OPEN_END, { autoRenew: false }));

    expect(await listOne(buyer.id)).toMatchObject({
      currentPrice: { id: onSale.price.id },
      canPay: false,
    });
  });

  it("is null when there is no price at all, and he cannot pay", async () => {
    const buyer = await createTrackedBuyer(ids);
    const onSale = await createProductOnSale(ids);

    await cleanupRaw.price.delete({ where: { id: onSale.price.id } });
    await createTestSubscription(
      buyer.id,
      onSale.product.id,
      form("ACTIVE", OPEN_END, { autoRenew: false }),
    );

    expect(await listOne(buyer.id)).toMatchObject({ currentPrice: null, canPay: false });
  });
});

describe("my subscriptions, when he cannot pay", () => {
  it.each([
    ["inactive", { isActive: false }],
    ["soft-deleted", { deletedAt: PERIOD_START }],
  ])("still list a product that is %s, with its title", async (_name, product) => {
    const buyer = await createTrackedBuyer(ids);
    const offSale = await createProductOnSale(ids, { product });

    await createPaidSubscription(
      buyer.id,
      offSale,
      form("PAST_DUE", PAST_END, { graceEndsAt: OPEN_GRACE_END }),
    );

    expect(await listOne(buyer.id)).toMatchObject({
      productId: offSale.product.id,
      productTitle: offSale.product.title,
      status: "PAST_DUE",
      isAccessOpen: true,
      canPay: false,
    });
  });

  it("offer no payment where another paid subscription covers every plan", async () => {
    const buyer = await createTrackedBuyer(ids);
    const lapsed = await createProductOnSale(ids);
    const covering = await createProductOnSale(ids, { plans: lapsed.plans });
    const lapsedRow = await createPaidSubscription(
      buyer.id,
      lapsed,
      form("EXPIRED", PAST_END, { endedAt: PAST_END }),
    );

    await createPaidSubscription(buyer.id, covering, form("ACTIVE", OPEN_END));

    const { subscriptions } = await api.list(buyer.id);

    expect(subscriptions.find(({ id }) => id === lapsedRow.id)).toMatchObject({ canPay: false });
  });
});

describe("my subscriptions, what they never tell", () => {
  it("hold neither the card token nor the provider's id nor the athlete's", async () => {
    const buyer = await createTrackedBuyer(ids);
    const onSale = await createProductOnSale(ids);
    const cardToken = `test-card-${crypto.randomUUID()}`;
    const providerSubscriptionId = `test-provider-${crypto.randomUUID()}`;
    const row = await createPaidSubscription(buyer.id, onSale, {
      ...form("ACTIVE", OPEN_END),
      cardToken,
      providerSubscriptionId,
    });

    const serialized = JSON.stringify(await api.list(buyer.id));

    expect(serialized).toContain(row.id);
    expect(serialized).not.toContain(cardToken);
    expect(serialized).not.toContain(providerSubscriptionId);
    expect(serialized).not.toContain(buyer.id);
  });
});
