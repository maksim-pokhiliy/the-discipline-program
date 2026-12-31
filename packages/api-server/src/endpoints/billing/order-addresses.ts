export const PURCHASE_RETURN_PATH = "/purchase";

export type CheckoutRefusal =
  | "ALREADY_YOURS"
  | "PAYMENT_PROCESSING"
  | "NOT_FOR_SALE"
  | "PAYMENTS_DOWN"
  | "LINK_UNKNOWN";
