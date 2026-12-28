import type { PaymentPort } from "../../infrastructure/payment";

import { type ListResult } from "./reconciliation";

export type BillingRunReport = {
  isPaymentsAvailable: boolean;
  stopped: number;
  ended: number;
  questions: ListResult;
  charges: ListResult &
    Record<"paid" | "declined" | "notTaken" | "unanswered" | "notCharged", number>;
  refundChecks: ListResult;
};

export type BillingRunDeps = {
  getPayment: () => PaymentPort;
  now?: (() => Date) | undefined;
};

export type BillingRunApi = {
  run(): Promise<BillingRunReport>;
};

export const createBillingRunApi = (_deps: BillingRunDeps): BillingRunApi => ({
  run: async () => {
    throw new Error("billingRunApi.run is not implemented");
  },
});
