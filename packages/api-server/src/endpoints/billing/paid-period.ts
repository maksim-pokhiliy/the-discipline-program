import { SubscriptionStatus } from "@repo/contracts/billing/subscription";
import { type Period } from "@repo/contracts/common";
import { InternalServerError } from "@repo/errors";

import { addPeriodInKyiv } from "./kyiv-calendar";
import { settleSubscription } from "./subscription-now";
import {
  applySubscriptionEvent,
  canceledAccessEnd,
  isRealDate,
} from "./subscription-state-machine";
import { type PaidPeriod, type SubscriptionState } from "./subscription-state-machine.types";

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

export const isEndingLater = (state: SubscriptionState, other: SubscriptionState): boolean => {
  const end = accessEndOf(state);
  const otherEnd = accessEndOf(other);

  return otherEnd !== null && (end === null || end > otherEnd);
};

const paidPeriodStart = (state: SubscriptionState | null, paidAt: Date): Date => {
  if (state === null) {
    return paidAt;
  }

  const accessEnd = accessEndOf(state);
  const isOpen = accessEnd === null || paidAt < accessEnd;

  return isOpen || paidAt < state.currentPeriodEnd ? state.currentPeriodEnd : paidAt;
};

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
  const periodStart = paidPeriodStart(settled, paidAt);
  const periodEnd = addPeriodInKyiv(periodStart, period);
  const transition = applyPaidPeriod(settled, payment, { periodStart, periodEnd });

  if (transition.kind === "refused") {
    throw new InternalServerError("Payment cannot be applied to the subscription", {
      kind,
      status: settled?.status ?? null,
      reason: transition.reason,
    });
  }

  return { next: transition.next, periodStart, periodEnd };
};
