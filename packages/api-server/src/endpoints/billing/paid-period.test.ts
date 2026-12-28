import { describe, expect, it } from "vitest";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";
import { PeriodUnit } from "@repo/contracts/common";
import { InternalServerError } from "@repo/errors";

import {
  buildState,
  CANCELED,
  CANCELED_AT,
  canceledAt,
  EXPIRED,
  expiredAfterCancelAt,
  fourWeeksAfter,
  IN_GRACE,
  IN_PERIOD,
  LONG_AFTER,
  NEXT_END,
  ONE_OFF,
  PAST_DUE,
  PERIOD_END,
  PERIOD_START,
  RENEWING,
  shifted,
} from "./__fixtures__/subscription-states";
import { type AppliedPayment, applyPayment, type Payment } from "./paid-period";
import { type SubscriptionState } from "./subscription-state-machine.types";

const FOUR_WEEKS = { periodCount: 4, periodUnit: PeriodUnit.WEEK };
const INVALID_DATE = new Date(Number.NaN);
const LATER_CANCEL = shifted(IN_PERIOD, 1);
const CANCEL_IN_GRACE = shifted(IN_GRACE, 1);

const purchaseAt = (paidAt: Date, autoRenew: boolean): Payment => ({
  kind: "purchase",
  paidAt,
  period: FOUR_WEEKS,
  autoRenew,
});

const renewalAt = (paidAt: Date): Payment => ({ kind: "renewal", paidAt, period: FOUR_WEEKS });

const extension = (next: Partial<SubscriptionState>): AppliedPayment => ({
  next: buildState({ currentPeriodEnd: NEXT_END, ...next }),
  periodStart: PERIOD_END,
  periodEnd: NEXT_END,
});

const periodFrom = (start: Date, next: Partial<SubscriptionState>): AppliedPayment => ({
  next: buildState({
    currentPeriodStart: start,
    currentPeriodEnd: fourWeeksAfter(start),
    ...next,
  }),
  periodStart: start,
  periodEnd: fourWeeksAfter(start),
});

type Row = [name: string, state: SubscriptionState | null, paidAt: Date, applied: AppliedPayment];

const STAYS_CANCELED = { status: SubscriptionStatus.CANCELED };

const purchaseRows = (autoRenew: boolean): Row[] => [
  ["no subscription", null, IN_PERIOD, periodFrom(IN_PERIOD, { autoRenew })],
  ["an open one-off subscription", ONE_OFF, IN_PERIOD, extension({ autoRenew })],
  [
    "a one-off one whose end has passed",
    ONE_OFF,
    LONG_AFTER,
    periodFrom(LONG_AFTER, { autoRenew }),
  ],
  ["one that renews itself", RENEWING, IN_PERIOD, extension({ autoRenew: true })],
  ["one that renews itself, past its end", RENEWING, LONG_AFTER, extension({ autoRenew: true })],
  ["one in its grace", PAST_DUE, IN_GRACE, periodFrom(PERIOD_END, { autoRenew })],
  ["one whose grace has passed", PAST_DUE, LONG_AFTER, periodFrom(LONG_AFTER, { autoRenew })],
  ["one cancelled before the payment", CANCELED, IN_PERIOD, extension({ autoRenew })],
  [
    "one cancelled before the payment, past its end",
    CANCELED,
    LONG_AFTER,
    periodFrom(LONG_AFTER, { autoRenew }),
  ],
  [
    "one cancelled after the payment",
    canceledAt(LATER_CANCEL),
    IN_PERIOD,
    extension({ ...STAYS_CANCELED, canceledAt: LATER_CANCEL }),
  ],
  ["an expired one", EXPIRED, LONG_AFTER, periodFrom(LONG_AFTER, { autoRenew })],
  [
    "one that expired after a cancel before the payment",
    expiredAfterCancelAt(CANCELED_AT),
    LONG_AFTER,
    periodFrom(LONG_AFTER, { autoRenew }),
  ],
  [
    "one that expired by a cancel after the payment",
    expiredAfterCancelAt(CANCEL_IN_GRACE),
    IN_GRACE,
    periodFrom(PERIOD_END, { ...STAYS_CANCELED, canceledAt: CANCEL_IN_GRACE }),
  ],
];

const RENEWAL_ROWS: Row[] = [
  ["an open one-off subscription", ONE_OFF, IN_PERIOD, extension({ autoRenew: false })],
  [
    "a one-off one whose end has passed",
    ONE_OFF,
    LONG_AFTER,
    periodFrom(LONG_AFTER, { autoRenew: false }),
  ],
  ["one that renews itself", RENEWING, PERIOD_END, periodFrom(PERIOD_END, {})],
  ["one that renews itself, long past its end", RENEWING, LONG_AFTER, periodFrom(PERIOD_END, {})],
  ["one in its grace", PAST_DUE, IN_GRACE, periodFrom(PERIOD_END, {})],
  ["one whose grace has passed", PAST_DUE, LONG_AFTER, periodFrom(LONG_AFTER, {})],
  [
    "one cancelled before the payment",
    CANCELED,
    IN_PERIOD,
    extension({ ...STAYS_CANCELED, canceledAt: CANCELED_AT }),
  ],
  [
    "one cancelled after the payment",
    canceledAt(LATER_CANCEL),
    IN_PERIOD,
    extension({ ...STAYS_CANCELED, canceledAt: LATER_CANCEL }),
  ],
  [
    "one that expired after a cancel",
    expiredAfterCancelAt(CANCELED_AT),
    LONG_AFTER,
    periodFrom(LONG_AFTER, { ...STAYS_CANCELED, canceledAt: CANCELED_AT }),
  ],
  ["an expired one that renewed itself", EXPIRED, LONG_AFTER, periodFrom(LONG_AFTER, {})],
  [
    "an expired one-off one",
    { ...EXPIRED, autoRenew: false },
    LONG_AFTER,
    periodFrom(LONG_AFTER, { autoRenew: false }),
  ],
];

describe.each([
  ["the auto-renewing form", true],
  ["the one-period form", false],
])("a purchase in %s", (_form, autoRenew) => {
  it.each(purchaseRows(autoRenew))("applied to %s", (_name, state, paidAt, applied) => {
    expect(applyPayment(state, purchaseAt(paidAt, autoRenew))).toStrictEqual(applied);
  });
});

describe("a renewal", () => {
  it.each(RENEWAL_ROWS)("applied to %s", (_name, state, paidAt, applied) => {
    expect(applyPayment(state, renewalAt(paidAt))).toStrictEqual(applied);
  });

  it("throws without a subscription", () => {
    expect(() => applyPayment(null, renewalAt(IN_PERIOD))).toThrow(InternalServerError);
  });
});

describe.each<[string, SubscriptionState | null]>([
  ["no subscription", null],
  ["an active one that renews itself", RENEWING],
  ["an active one-off one", ONE_OFF],
  ["a past-due one", PAST_DUE],
  ["a cancelled one", CANCELED],
  ["an expired one", EXPIRED],
])("a payment without a usable date over %s", (_name, state) => {
  it.each([
    ["purchase", purchaseAt(INVALID_DATE, true)],
    ["renewal", renewalAt(INVALID_DATE)],
  ])("throws for a %s", (_kind, payment) => {
    expect(() => applyPayment(state, payment)).toThrow(InternalServerError);
  });
});

describe("a payment and the state it is given", () => {
  it.each([
    ["an open one", ONE_OFF, IN_PERIOD],
    ["one past its end", ONE_OFF, LONG_AFTER],
    ["one past its grace", PAST_DUE, LONG_AFTER],
    ["a cancelled one", CANCELED, IN_PERIOD],
  ])("leaves %s as it was", (_name, given, paidAt) => {
    const state = structuredClone(given);

    expect(applyPayment(state, purchaseAt(paidAt, true)).periodEnd > PERIOD_START).toBe(true);
    expect(state).toStrictEqual(given);
  });
});
