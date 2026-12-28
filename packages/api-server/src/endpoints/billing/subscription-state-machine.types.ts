import { type Subscription } from "@repo/contracts/billing/subscription";

export type SubscriptionState = Pick<
  Subscription,
  | "status"
  | "autoRenew"
  | "currentPeriodStart"
  | "currentPeriodEnd"
  | "graceEndsAt"
  | "canceledAt"
  | "endedAt"
>;

export type SubscriptionEvent =
  | {
      kind: "purchase-paid";
      paidAt: Date;
      periodStart: Date;
      periodEnd: Date;
      autoRenew: boolean;
    }
  | { kind: "renewal-paid"; paidAt: Date; periodStart: Date; periodEnd: Date }
  | { kind: "payment-refunded"; refundedAt: Date; periodEnd: Date }
  | { kind: "renewal-declined"; declinedAt: Date }
  | { kind: "grace-ended"; now: Date }
  | { kind: "cancel-requested"; canceledAt: Date }
  | { kind: "period-ended"; now: Date };

export type EventOf<Kind extends SubscriptionEvent["kind"]> = Extract<
  SubscriptionEvent,
  { kind: Kind }
>;

export type PaidPeriod = { periodStart: Date; periodEnd: Date };

export type SubscriptionRefusal = "NO_TRANSITION" | "STALE" | "NOT_DUE" | "UNAPPLIED_PAYMENT";

export type SubscriptionTransition =
  | { kind: "applied"; next: SubscriptionState }
  | { kind: "refused"; reason: SubscriptionRefusal };
