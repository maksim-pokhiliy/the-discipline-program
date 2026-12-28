import { describe, expect, it } from "vitest";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";
import { InternalServerError } from "@repo/errors";

import {
  buildState,
  canceledAt,
  EXPIRED,
  expiredAfterCancelAt,
  IN_GRACE,
  LONG_AFTER,
  NEXT_END,
  PERIOD_END,
  PERIOD_START,
  shifted,
} from "./__fixtures__/subscription-states";
import { applySubscriptionEvent } from "./subscription-state-machine";
import { type SubscriptionEvent, type SubscriptionState } from "./subscription-state-machine.types";

const PAID_AT = new Date("2027-05-20T12:00:00.000Z");
const BEFORE_PAYMENT = shifted(PAID_AT, -1);
const AFTER_PAYMENT = shifted(PAID_AT, 1);
const INVALID_DATE = new Date(Number.NaN);

const FORMS: [formName: string, autoRenew: boolean][] = [
  ["the auto-renewing form", true],
  ["the one-period form", false],
];

const purchase = (paidAt: Date, autoRenew: boolean): SubscriptionEvent => ({
  kind: "purchase-paid",
  paidAt,
  periodStart: PERIOD_END,
  periodEnd: NEXT_END,
  autoRenew,
});

const renewal = (paidAt: Date, periodStart: Date, periodEnd: Date): SubscriptionEvent => ({
  kind: "renewal-paid",
  paidAt,
  periodStart,
  periodEnd,
});

const expectNext = (
  state: SubscriptionState,
  event: SubscriptionEvent,
  next: SubscriptionState,
): void => {
  expect(applySubscriptionEvent(state, event)).toStrictEqual({ kind: "applied", next });
};

describe.each(FORMS)("a purchase in %s over a cancelled subscription", (_form, autoRenew) => {
  it.each([
    ["at the instant of the payment", PAID_AT],
    ["a millisecond after the payment", AFTER_PAYMENT],
  ])("adds the period and stays cancelled when it was cancelled %s", (_name, cancel) => {
    expectNext(
      { ...canceledAt(cancel), autoRenew: !autoRenew },
      purchase(PAID_AT, autoRenew),
      buildState({
        status: SubscriptionStatus.CANCELED,
        autoRenew: !autoRenew,
        currentPeriodEnd: NEXT_END,
        canceledAt: cancel,
      }),
    );
  });

  it("stays active when it was cancelled a millisecond before the payment", () => {
    expectNext(
      { ...canceledAt(BEFORE_PAYMENT), autoRenew: !autoRenew },
      purchase(PAID_AT, autoRenew),
      buildState({ autoRenew, currentPeriodEnd: NEXT_END }),
    );
  });

  it("opens the period and stays cancelled over one expired after a later cancel", () => {
    const cancel = shifted(IN_GRACE, 1);

    expectNext(
      { ...expiredAfterCancelAt(cancel), autoRenew: !autoRenew },
      purchase(IN_GRACE, autoRenew),
      buildState({
        status: SubscriptionStatus.CANCELED,
        autoRenew: !autoRenew,
        currentPeriodStart: PERIOD_END,
        currentPeriodEnd: NEXT_END,
        canceledAt: cancel,
      }),
    );
  });
});

describe("a paid renewal over an expired subscription that was never cancelled", () => {
  it.each(FORMS)("revives it and keeps %s of the row", (_form, autoRenew) => {
    const periodEnd = shifted(LONG_AFTER, 1);

    expectNext(
      { ...EXPIRED, autoRenew },
      renewal(LONG_AFTER, LONG_AFTER, periodEnd),
      buildState({ autoRenew, currentPeriodStart: LONG_AFTER, currentPeriodEnd: periodEnd }),
    );
  });
});

describe("a paid renewal over a cancelled subscription", () => {
  it.each([
    ["before", BEFORE_PAYMENT],
    ["after", AFTER_PAYMENT],
  ])("adds the period and stays cancelled when it was cancelled %s it", (_name, cancel) => {
    expectNext(
      canceledAt(cancel),
      renewal(PAID_AT, PERIOD_END, NEXT_END),
      buildState({
        status: SubscriptionStatus.CANCELED,
        currentPeriodStart: PERIOD_START,
        currentPeriodEnd: NEXT_END,
        canceledAt: cancel,
      }),
    );
  });
});

describe("a paid purchase without a payment date", () => {
  it.each([
    ["with no row", null],
    ["over an expired subscription", EXPIRED],
  ])("throws %s", (_name, state) => {
    expect(() => applySubscriptionEvent(state, purchase(INVALID_DATE, true))).toThrow(
      InternalServerError,
    );
  });
});
