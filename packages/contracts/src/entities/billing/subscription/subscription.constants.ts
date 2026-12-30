export enum BillingProvider {
  MONOBANK = "MONOBANK",
  MANUAL = "MANUAL",
  FREE = "FREE",
}

export enum SubscriptionStatus {
  ACTIVE = "ACTIVE",
  PAST_DUE = "PAST_DUE",
  CANCELED = "CANCELED",
  EXPIRED = "EXPIRED",
}

export enum SubscriptionClosedReason {
  PAYMENT_FAILED = "PAYMENT_FAILED",
  CANCELED = "CANCELED",
  PERIOD_ENDED = "PERIOD_ENDED",
  ENDED = "ENDED",
}
