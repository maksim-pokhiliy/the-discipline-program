import { type SubscriptionClosedReason } from "@repo/contracts/billing/subscription";

import { type SubscriptionState } from "./subscription-state-machine.types";

export const closedReasonOf = (
  _state: Pick<SubscriptionState, "autoRenew" | "canceledAt" | "currentPeriodEnd" | "endedAt">,
): SubscriptionClosedReason => {
  throw new Error("closedReasonOf is not implemented");
};
