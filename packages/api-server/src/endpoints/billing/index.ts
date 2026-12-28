import "../../instrumentation/ensure-di";

import { getDefaultPayment } from "../../infrastructure/payment";

import { createBillingPurchaseApi } from "./purchase";
import { createBillingSubscriptionApi } from "./subscription";

export { BILLING_WEBHOOK_PATH } from "./purchase-invoice";

export const billingPurchaseApi = createBillingPurchaseApi({ getPayment: getDefaultPayment });

export const billingSubscriptionApi = createBillingSubscriptionApi();
