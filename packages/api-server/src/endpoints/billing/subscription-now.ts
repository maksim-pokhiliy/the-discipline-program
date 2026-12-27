import { notImplemented } from "../../utils/not-implemented";

import { type SubscriptionState } from "./subscription-state-machine.types";

export const settleSubscription = (_state: SubscriptionState, _now: Date): SubscriptionState =>
  notImplemented("settleSubscription");
