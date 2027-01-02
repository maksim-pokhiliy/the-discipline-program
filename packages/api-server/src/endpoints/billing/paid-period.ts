import { SubscriptionStatus } from "@repo/contracts/billing/subscription";
import { type Period } from "@repo/contracts/common";
import { InternalServerError } from "@repo/errors";

import { MS_PER_DAY } from "../../utils/date-helpers";

import { addPeriodInKyiv } from "./kyiv-calendar";
import { settleSubscription } from "./subscription-now";
import {
  applySubscriptionEvent,
  canceledAccessEnd,
  isRealDate,
  SUBSCRIPTION_GRACE_DAYS,
} from "./subscription-state-machine";
import { type PaidPeriod, type SubscriptionState } from "./subscription-state-machine.types";

const GRACE_MS = SUBSCRIPTION_GRACE_DAYS * MS_PER_DAY;

export type Payment = { paidAt: Date; period: Period } & (
  | { kind: "purchase"; autoRenew: boolean }
  | { kind: "renewal" }
);

export type AppliedPayment = {
  next: SubscriptionState;
  periodStart: Date;
  periodEnd: Date;
};

export const accessEndOf = (state: SubscriptionState): Date | null => {
  switch (state.status) {
    case SubscriptionStatus.ACTIVE:
      return state.autoRenew ? null : state.currentPeriodEnd;
    case SubscriptionStatus.PAST_DUE:
      return state.graceEndsAt ?? state.currentPeriodEnd;
    case SubscriptionStatus.CANCELED:
      return canceledAccessEnd(state);
    case SubscriptionStatus.EXPIRED:
      return state.endedAt ?? state.currentPeriodEnd;
  }
};

export const accessNowOf = (
  state: SubscriptionState,
  now: Date,
): { settled: SubscriptionState; endsAt: Date; nextChargeAt: Date | null } => {
  const settled = settleSubscription(state, now);
  const { currentPeriodEnd } = settled;
  const accessEnd = accessEndOf(settled);

  return {
    settled,
    endsAt: accessEnd ?? currentPeriodEnd,
    nextChargeAt: accessEnd === null ? currentPeriodEnd : null,
  };
};

export const isEndingLater = (state: SubscriptionState, other: SubscriptionState): boolean => {
  const end = accessEndOf(state);
  const otherEnd = accessEndOf(other);

  return otherEnd !== null && (end === null || end > otherEnd);
};

export const firstDeclineOf = ({
  status,
  graceEndsAt,
  canceledAt,
  endedAt,
}: SubscriptionState): Date | null => {
  const graceEnd = status === SubscriptionStatus.PAST_DUE ? graceEndsAt : endedAt;

  return graceEnd === null || canceledAt !== null ? null : new Date(graceEnd.getTime() - GRACE_MS);
};

const isTooLate = (state: SubscriptionState, paidAt: Date): boolean => {
  const lateSince = state.status === SubscriptionStatus.ACTIVE ? paidAt : firstDeclineOf(state);

  return lateSince !== null && lateSince.getTime() - state.currentPeriodEnd.getTime() > GRACE_MS;
};

const paidPeriodStart = (
  state: SubscriptionState | null,
  { kind, paidAt, period }: Payment,
): Date => {
  if (state === null) {
    return paidAt;
  }

  const { status, currentPeriodEnd } = state;

  if (paidAt < currentPeriodEnd) {
    return currentPeriodEnd;
  }

  const accessEnd = accessEndOf(state);

  if (accessEnd !== null && paidAt >= accessEnd) {
    return paidAt;
  }

  if (status === SubscriptionStatus.ACTIVE && kind === "purchase") {
    return currentPeriodEnd;
  }

  const isOverAtPayment = addPeriodInKyiv(currentPeriodEnd, period) <= paidAt;

  return isOverAtPayment || isTooLate(state, paidAt) ? paidAt : currentPeriodEnd;
};

const stateToExtend = (
  state: SubscriptionState | null,
  periodStart: Date,
): SubscriptionState | null =>
  state?.status === SubscriptionStatus.PAST_DUE && periodStart > state.currentPeriodEnd
    ? { ...state, status: SubscriptionStatus.EXPIRED, endedAt: periodStart }
    : state;

const applyPaidPeriod = (state: SubscriptionState | null, payment: Payment, paid: PaidPeriod) => {
  const { paidAt } = payment;

  return payment.kind === "purchase"
    ? applySubscriptionEvent(state, {
        kind: "purchase-paid",
        paidAt,
        ...paid,
        autoRenew: payment.autoRenew,
      })
    : applySubscriptionEvent(state, { kind: "renewal-paid", paidAt, ...paid });
};

export const applyPayment = (state: SubscriptionState | null, payment: Payment): AppliedPayment => {
  const { paidAt, period, kind } = payment;

  if (!isRealDate(paidAt)) {
    throw new InternalServerError("Payment has no usable date", { kind });
  }

  const settled = state === null ? null : settleSubscription(state, paidAt);
  const periodStart = paidPeriodStart(settled, payment);
  const periodEnd = addPeriodInKyiv(periodStart, period);
  const transition = applyPaidPeriod(stateToExtend(settled, periodStart), payment, {
    periodStart,
    periodEnd,
  });

  if (transition.kind === "refused") {
    throw new InternalServerError("Payment cannot be applied to the subscription", {
      kind,
      status: settled?.status ?? null,
      reason: transition.reason,
    });
  }

  return { next: transition.next, periodStart, periodEnd };
};
