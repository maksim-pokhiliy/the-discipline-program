import { SubscriptionStatus } from "@repo/contracts/billing/subscription";

import { MS_PER_DAY } from "../../utils/date-helpers";

import {
  type SubscriptionEvent,
  type SubscriptionRefusal,
  type SubscriptionState,
  type SubscriptionTransition,
} from "./subscription-state-machine.types";

export const SUBSCRIPTION_GRACE_DAYS = 2;

type EventOf<Kind extends SubscriptionEvent["kind"]> = Extract<SubscriptionEvent, { kind: Kind }>;

type PaidPeriod = { periodStart: Date; periodEnd: Date };

type StatusChange = Pick<SubscriptionState, "status"> &
  Partial<Pick<SubscriptionState, "graceEndsAt" | "canceledAt" | "endedAt">>;

const refused = (reason: SubscriptionRefusal): SubscriptionTransition => ({
  kind: "refused",
  reason,
});

const startPeriod = (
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

const changeStatus = (
  { autoRenew, currentPeriodStart, currentPeriodEnd }: SubscriptionState,
  { status, graceEndsAt = null, canceledAt = null, endedAt = null }: StatusChange,
): SubscriptionTransition => ({
  kind: "applied",
  next: {
    status,
    autoRenew,
    currentPeriodStart,
    currentPeriodEnd,
    graceEndsAt,
    canceledAt,
    endedAt,
  },
});

const graceEndAfter = (declinedAt: Date): Date =>
  new Date(declinedAt.getTime() + SUBSCRIPTION_GRACE_DAYS * MS_PER_DAY);

const canceledAccessEnd = ({ currentPeriodEnd, canceledAt }: SubscriptionState): Date =>
  canceledAt !== null && canceledAt > currentPeriodEnd ? canceledAt : currentPeriodEnd;

const canRenew = (state: SubscriptionState, paidAt: Date): boolean => {
  switch (state.status) {
    case SubscriptionStatus.ACTIVE:
      return state.autoRenew;
    case SubscriptionStatus.PAST_DUE:
      return state.graceEndsAt !== null && paidAt < state.graceEndsAt;
    case SubscriptionStatus.CANCELED:
    case SubscriptionStatus.EXPIRED:
      return false;
  }
};

const applyWithoutRow = (event: SubscriptionEvent): SubscriptionTransition => {
  switch (event.kind) {
    case "purchase-paid":
      return startPeriod(event, event.autoRenew);
    case "renewal-paid":
      return refused("UNAPPLIED_PAYMENT");
    case "renewal-declined":
    case "grace-ended":
    case "cancel-requested":
    case "period-ended":
      return refused("NO_TRANSITION");
  }
};

const applyPurchasePaid = (
  state: SubscriptionState,
  event: EventOf<"purchase-paid">,
): SubscriptionTransition => {
  if (event.periodStart <= state.currentPeriodStart) {
    return refused("STALE");
  }

  switch (state.status) {
    case SubscriptionStatus.CANCELED:
    case SubscriptionStatus.EXPIRED:
      return startPeriod(event, event.autoRenew);
    case SubscriptionStatus.ACTIVE:
    case SubscriptionStatus.PAST_DUE:
      return refused("UNAPPLIED_PAYMENT");
  }
};

const applyRenewalPaid = (
  state: SubscriptionState,
  event: EventOf<"renewal-paid">,
): SubscriptionTransition => {
  if (event.periodStart < state.currentPeriodEnd) {
    return refused("STALE");
  }

  return canRenew(state, event.paidAt)
    ? startPeriod(event, state.autoRenew)
    : refused("UNAPPLIED_PAYMENT");
};

const applyRenewalDeclined = (
  state: SubscriptionState,
  { declinedAt }: EventOf<"renewal-declined">,
): SubscriptionTransition => {
  switch (state.status) {
    case SubscriptionStatus.ACTIVE:
      if (declinedAt < state.currentPeriodEnd) {
        return refused("STALE");
      }

      return state.autoRenew
        ? changeStatus(state, {
            status: SubscriptionStatus.PAST_DUE,
            graceEndsAt: graceEndAfter(declinedAt),
          })
        : refused("NO_TRANSITION");
    case SubscriptionStatus.PAST_DUE:
      return refused("STALE");
    case SubscriptionStatus.CANCELED:
    case SubscriptionStatus.EXPIRED:
      return refused("NO_TRANSITION");
  }
};

const applyGraceEnded = (
  state: SubscriptionState,
  { now }: EventOf<"grace-ended">,
): SubscriptionTransition => {
  switch (state.status) {
    case SubscriptionStatus.PAST_DUE:
      return state.graceEndsAt !== null && now < state.graceEndsAt
        ? refused("NOT_DUE")
        : changeStatus(state, {
            status: SubscriptionStatus.EXPIRED,
            endedAt: state.graceEndsAt ?? now,
          });
    case SubscriptionStatus.EXPIRED:
      return refused("STALE");
    case SubscriptionStatus.ACTIVE:
    case SubscriptionStatus.CANCELED:
      return refused("NO_TRANSITION");
  }
};

const applyCancelRequested = (
  state: SubscriptionState,
  { canceledAt }: EventOf<"cancel-requested">,
): SubscriptionTransition => {
  switch (state.status) {
    case SubscriptionStatus.ACTIVE:
    case SubscriptionStatus.PAST_DUE:
      return changeStatus(state, { status: SubscriptionStatus.CANCELED, canceledAt });
    case SubscriptionStatus.CANCELED:
      return refused("STALE");
    case SubscriptionStatus.EXPIRED:
      return refused("NO_TRANSITION");
  }
};

const applyPeriodEnded = (
  state: SubscriptionState,
  { now }: EventOf<"period-ended">,
): SubscriptionTransition => {
  switch (state.status) {
    case SubscriptionStatus.ACTIVE:
      if (state.autoRenew) {
        return refused("NO_TRANSITION");
      }

      return now < state.currentPeriodEnd
        ? refused("NOT_DUE")
        : changeStatus(state, {
            status: SubscriptionStatus.EXPIRED,
            endedAt: state.currentPeriodEnd,
          });
    case SubscriptionStatus.CANCELED:
      return now < state.currentPeriodEnd
        ? refused("NOT_DUE")
        : changeStatus(state, {
            status: SubscriptionStatus.EXPIRED,
            canceledAt: state.canceledAt,
            endedAt: canceledAccessEnd(state),
          });
    case SubscriptionStatus.EXPIRED:
      return refused("STALE");
    case SubscriptionStatus.PAST_DUE:
      return refused("NO_TRANSITION");
  }
};

export const applySubscriptionEvent = (
  state: SubscriptionState | null,
  event: SubscriptionEvent,
): SubscriptionTransition => {
  if (state === null) {
    return applyWithoutRow(event);
  }

  switch (event.kind) {
    case "purchase-paid":
      return applyPurchasePaid(state, event);
    case "renewal-paid":
      return applyRenewalPaid(state, event);
    case "renewal-declined":
      return applyRenewalDeclined(state, event);
    case "grace-ended":
      return applyGraceEnded(state, event);
    case "cancel-requested":
      return applyCancelRequested(state, event);
    case "period-ended":
      return applyPeriodEnded(state, event);
  }
};
