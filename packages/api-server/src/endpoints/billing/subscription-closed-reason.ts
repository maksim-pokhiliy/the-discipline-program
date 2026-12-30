import { SubscriptionClosedReason } from "@repo/contracts/billing/subscription";

import { type SubscriptionState } from "./subscription-state-machine.types";

export const closedReasonOf = ({
  autoRenew,
  canceledAt,
}: Pick<SubscriptionState, "autoRenew" | "canceledAt">): SubscriptionClosedReason => {
  if (canceledAt !== null) {
    return SubscriptionClosedReason.CANCELED;
  }

  return autoRenew
    ? SubscriptionClosedReason.PAYMENT_FAILED
    : SubscriptionClosedReason.PERIOD_ENDED;
};
