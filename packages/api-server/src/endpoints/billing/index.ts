import "../../instrumentation/ensure-di";

import { getDefaultPayment, type PaymentPort } from "../../infrastructure/payment";

import { createBillingRunApi } from "./billing-run";
import { requireCardTokenKey } from "./card-token-cipher";
import { createBillingPurchaseApi } from "./purchase";
import { createBillingSubscriptionApi } from "./subscription";
import { createBillingWebhookApi } from "./webhook";

export { BILLING_WEBHOOK_PATH } from "./purchase-invoice";

const getPayment = (): PaymentPort => {
  requireCardTokenKey();

  return getDefaultPayment();
};

export const billingRunApi = createBillingRunApi({ getPayment });

export const billingPurchaseApi = createBillingPurchaseApi({ getPayment });

export const billingSubscriptionApi = createBillingSubscriptionApi();

export const billingWebhookApi = createBillingWebhookApi({ getPayment });
