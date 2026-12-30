import { describe, expect, it } from "vitest";

import {
  athleteSubscriptionSchema,
  athleteSubscriptionsResponseSchema,
} from "./subscription-api.schema";

const SUBSCRIPTION = {
  id: "clz00000000000000000sub1",
  productId: "clz00000000000000000prd1",
  productTitle: "Strength",
  status: "PAST_DUE",
  autoRenew: true,
  currentPeriodStart: new Date("2027-02-10T08:00:00.000Z"),
  currentPeriodEnd: new Date("2027-03-10T08:00:00.000Z"),
  graceEndsAt: new Date("2027-03-12T08:00:00.000Z"),
  canceledAt: new Date("2027-03-11T08:00:00.000Z"),
  endedAt: new Date("2027-03-12T08:00:00.000Z"),
  currentPrice: {
    id: "clz00000000000000000prc1",
    amountCents: 120_000,
    currency: "UAH",
    periodCount: 4,
    periodUnit: "WEEK",
    isAutoRenewOffered: true,
  },
  isAccessOpen: true,
  canCancel: true,
  canPay: true,
  canRetryCharge: true,
  retriesLeft: 5,
  closedReason: null,
  enrolledPlanIds: ["clz00000000000000000pln1"],
};

const WITHOUT_DATES = {
  ...SUBSCRIPTION,
  graceEndsAt: null,
  canceledAt: null,
  endedAt: null,
  currentPrice: null,
};

const PRIVATE_FIELDS = {
  cardToken: "synthetic-cipher-text",
  providerSubscriptionId: "synthetic-provider-sub",
  userId: "clz00000000000000000usr1",
  provider: "MONOBANK",
};

describe("athleteSubscriptionsResponseSchema", () => {
  it("gives back the dates of an answer that travelled as JSON, and null for no date", () => {
    const answer = { subscriptions: [SUBSCRIPTION, WITHOUT_DATES] };
    const travelled: unknown = JSON.parse(JSON.stringify(answer));

    expect(athleteSubscriptionsResponseSchema.parse(travelled)).toEqual(answer);
  });
});

describe("athleteSubscriptionSchema", () => {
  it("drops the card token, the provider and the athlete that a row carries", () => {
    expect(athleteSubscriptionSchema.parse({ ...SUBSCRIPTION, ...PRIVATE_FIELDS })).toEqual(
      SUBSCRIPTION,
    );
  });

  it.each(Object.keys(PRIVATE_FIELDS))("has no %s in its shape", (field) => {
    expect(Object.keys(athleteSubscriptionSchema.shape)).not.toContain(field);
  });
});
