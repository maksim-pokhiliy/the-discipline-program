import type { PaymentPort, SignedWebhook } from "../../infrastructure/payment";
import { notImplemented } from "../../utils";

export type BillingWebhookDeps = {
  getPayment: () => PaymentPort;
  now?: (() => Date) | undefined;
};

export type BillingWebhookApi = {
  receive(webhook: SignedWebhook): Promise<void>;
};

export const createBillingWebhookApi = (_deps: BillingWebhookDeps): BillingWebhookApi => ({
  receive: async () => notImplemented("billingWebhookApi.receive"),
});
