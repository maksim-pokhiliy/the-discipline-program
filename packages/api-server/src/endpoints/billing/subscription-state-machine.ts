import {
  type SubscriptionEvent,
  type SubscriptionState,
  type SubscriptionTransition,
} from "./subscription-state-machine.types";

export const SUBSCRIPTION_GRACE_DAYS = 2;

export const applySubscriptionEvent = (
  _state: SubscriptionState | null,
  _event: SubscriptionEvent,
): SubscriptionTransition => {
  throw new Error("applySubscriptionEvent is not implemented");
};
