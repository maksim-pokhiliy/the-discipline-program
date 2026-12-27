import {
  type StartPurchaseRequest,
  type StartPurchaseResponse,
} from "@repo/contracts/billing/purchase";

import type { PaymentPort } from "../../infrastructure/payment";
import { notImplemented } from "../../utils/not-implemented";

export type BillingPurchaseDeps = {
  getPayment: () => PaymentPort;
  now?: (() => Date) | undefined;
};

export type BillingPurchaseApi = {
  start(userId: string, request: StartPurchaseRequest): Promise<StartPurchaseResponse>;
};

export const createBillingPurchaseApi = (_deps: BillingPurchaseDeps): BillingPurchaseApi => ({
  start: async (_userId, _request) => notImplemented("billingPurchaseApi.start"),
});
