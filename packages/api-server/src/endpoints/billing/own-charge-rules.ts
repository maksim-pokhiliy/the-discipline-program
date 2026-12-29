export const MAX_OWN_ATTEMPTS = 5;

export type OwnRetryRefusal =
  | "NOT_IN_GRACE"
  | "NO_CARD"
  | "CLOSED_FOR_GOOD"
  | "NO_SOLD_TERMS"
  | "NO_ATTEMPTS_LEFT";
