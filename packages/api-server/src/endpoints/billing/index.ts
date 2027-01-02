import "../../instrumentation/ensure-di";

import { getDefaultPayment, type PaymentPort } from "../../infrastructure/payment";

import { createBillingRunApi } from "./billing-run";
import { requireCardTokenKey } from "./card-token-cipher";
import { sendBillingEmail } from "./email-sender-lazy";
import { createBillingEmailApi } from "./email-sending";
import { createBillingOrderApi } from "./order";
import { createBillingRetryApi } from "./own-charge";
import { createBillingPurchaseApi } from "./purchase";
import { createBillingSubscriptionApi } from "./subscription";
import { createBillingWebhookApi } from "./webhook";

export { BILLING_WEBHOOK_PATH } from "./purchase-invoice";

const getPayment = (): PaymentPort => {
  requireCardTokenKey();

  return getDefaultPayment();
};

export const billingRunApi = createBillingRunApi({ getPayment, sendEmail: sendBillingEmail });

export const billingPurchaseApi = createBillingPurchaseApi({ getPayment });

export const billingOrderApi = createBillingOrderApi({ getPayment });

export const billingSubscriptionApi = createBillingSubscriptionApi();

export const billingRetryApi = createBillingRetryApi({ getPayment });

export const billingEmailApi = createBillingEmailApi({ sendEmail: sendBillingEmail });

export const billingWebhookApi = createBillingWebhookApi({ getPayment });
