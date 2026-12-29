import { type RetryChargeResponse } from "@repo/contracts/billing/subscription";

import type { PaymentPort } from "../../infrastructure/payment";
import { notImplemented } from "../../utils";

export type BillingRetryDeps = {
  getPayment: () => PaymentPort;
  now?: (() => Date) | undefined;
};

export type BillingRetryApi = {
  retry(userId: string, subscriptionId: string): Promise<RetryChargeResponse>;
};

export const createBillingRetryApi = (_deps: BillingRetryDeps): BillingRetryApi => ({
  retry: async () => notImplemented("billingRetryApi.retry"),
});
