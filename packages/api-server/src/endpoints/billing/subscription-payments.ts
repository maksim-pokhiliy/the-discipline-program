import { SubscriptionStatus } from "@repo/contracts/billing/subscription";

import {
  type EventOf,
  type PaidPeriod,
  type SubscriptionRefusal,
  type SubscriptionState,
  type SubscriptionTransition,
} from "./subscription-state-machine.types";

export const refused = (reason: SubscriptionRefusal): SubscriptionTransition => ({
  kind: "refused",
  reason,
});

export const startPeriod = (
  { periodStart, periodEnd }: PaidPeriod,
  autoRenew: boolean,
): SubscriptionTransition => ({
  kind: "applied",
  next: {
    status: SubscriptionStatus.ACTIVE,
    autoRenew,
    currentPeriodStart: periodStart,
    currentPeriodEnd: periodEnd,
    graceEndsAt: null,
    canceledAt: null,
    endedAt: null,
  },
});

const startCanceledPeriod = (
  { autoRenew, canceledAt }: SubscriptionState,
  { periodStart, periodEnd }: PaidPeriod,
): SubscriptionTransition => ({
  kind: "applied",
  next: {
    status: SubscriptionStatus.CANCELED,
    autoRenew,
    currentPeriodStart: periodStart,
    currentPeriodEnd: periodEnd,
    graceEndsAt: null,
    canceledAt,
    endedAt: null,
  },
});

const isStale = ({ currentPeriodEnd }: SubscriptionState, { periodStart }: PaidPeriod): boolean =>
  periodStart < currentPeriodEnd;

const isNextPeriod = (
  { currentPeriodEnd }: SubscriptionState,
  { periodStart }: PaidPeriod,
): boolean => periodStart.getTime() === currentPeriodEnd.getTime();

const joinedToRow = (state: SubscriptionState, paid: PaidPeriod): PaidPeriod => ({
  periodStart: isNextPeriod(state, paid) ? state.currentPeriodStart : paid.periodStart,
  periodEnd: paid.periodEnd,
});

const isCanceledSince = ({ canceledAt }: SubscriptionState, paidAt: Date): boolean =>
  canceledAt !== null && canceledAt >= paidAt;

const isInGrace = ({ graceEndsAt }: SubscriptionState, paidAt: Date): boolean =>
  graceEndsAt !== null && paidAt < graceEndsAt;

export const applyPurchasePaid = (
  state: SubscriptionState,
  event: EventOf<"purchase-paid">,
): SubscriptionTransition => {
  if (isStale(state, event)) {
    return refused("STALE");
  }

  switch (state.status) {
    case SubscriptionStatus.ACTIVE:
      return isNextPeriod(state, event)
        ? startPeriod(joinedToRow(state, event), state.autoRenew || event.autoRenew)
        : refused("UNAPPLIED_PAYMENT");
    case SubscriptionStatus.PAST_DUE:
      return isNextPeriod(state, event) && state.graceEndsAt !== null
        ? startPeriod(event, event.autoRenew)
        : refused("UNAPPLIED_PAYMENT");
    case SubscriptionStatus.CANCELED:
      return isCanceledSince(state, event.paidAt)
        ? startCanceledPeriod(state, joinedToRow(state, event))
        : startPeriod(joinedToRow(state, event), event.autoRenew);
    case SubscriptionStatus.EXPIRED:
      return isCanceledSince(state, event.paidAt)
        ? startCanceledPeriod(state, event)
        : startPeriod(event, event.autoRenew);
  }
};

const applyRenewalToActive = (
  state: SubscriptionState,
  event: EventOf<"renewal-paid">,
): SubscriptionTransition => {
  if (state.autoRenew) {
    return startPeriod(event, true);
  }

  return isNextPeriod(state, event)
    ? startPeriod(joinedToRow(state, event), false)
    : refused("UNAPPLIED_PAYMENT");
};

export const applyRenewalPaid = (
  state: SubscriptionState,
  event: EventOf<"renewal-paid">,
): SubscriptionTransition => {
  if (isStale(state, event)) {
    return refused("STALE");
  }

  switch (state.status) {
    case SubscriptionStatus.ACTIVE:
      return applyRenewalToActive(state, event);
    case SubscriptionStatus.PAST_DUE:
      return isInGrace(state, event.paidAt)
        ? startPeriod(event, state.autoRenew)
        : refused("UNAPPLIED_PAYMENT");
    case SubscriptionStatus.CANCELED:
      return startCanceledPeriod(state, joinedToRow(state, event));
    case SubscriptionStatus.EXPIRED:
      return state.canceledAt === null
        ? startPeriod(event, state.autoRenew)
        : startCanceledPeriod(state, event);
  }
};

export const applyPaymentRefunded = (
  state: SubscriptionState,
  { refundedAt, periodEnd }: EventOf<"payment-refunded">,
): SubscriptionTransition => {
  const { status, currentPeriodStart, currentPeriodEnd, graceEndsAt, canceledAt, endedAt } = state;
  const kept = { autoRenew: false, currentPeriodStart, canceledAt };

  if (status === SubscriptionStatus.EXPIRED) {
    return { kind: "applied", next: { ...kept, status, currentPeriodEnd, graceEndsAt, endedAt } };
  }

  const cut = { ...kept, currentPeriodEnd: periodEnd, graceEndsAt: null };

  if (periodEnd <= refundedAt) {
    return {
      kind: "applied",
      next: { ...cut, status: SubscriptionStatus.EXPIRED, endedAt: refundedAt },
    };
  }

  return {
    kind: "applied",
    next: {
      ...cut,
      status: status === SubscriptionStatus.PAST_DUE ? SubscriptionStatus.ACTIVE : status,
      endedAt: null,
    },
  };
};
