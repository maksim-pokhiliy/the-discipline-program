import { baseEnv } from "@repo/env/base";

import { platformUrl } from "./purchase-invoice";

export const PURCHASE_RETURN_PATH = "/purchase";

export type CheckoutRefusal =
  | "ALREADY_YOURS"
  | "PAYMENT_PROCESSING"
  | "NOT_FOR_SALE"
  | "PAYMENTS_DOWN"
  | "LINK_UNKNOWN";

export const returnUrlOf = (secret: string): string => {
  const url = new URL(PURCHASE_RETURN_PATH, baseEnv.NEXT_PUBLIC_MARKETING_URL);

  url.searchParams.set("secret", secret);

  return url.toString();
};

export const signInUrlOf = (orderId: string): string => platformUrl(`/athlete/checkout/${orderId}`);
