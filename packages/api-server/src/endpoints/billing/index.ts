import "../../instrumentation/ensure-di";

import { getDefaultPayment } from "../../infrastructure/payment";

import { createBillingPurchaseApi } from "./purchase";
import { createBillingSubscriptionApi } from "./subscription";

export const billingPurchaseApi = createBillingPurchaseApi({ getPayment: getDefaultPayment });

export const billingSubscriptionApi = createBillingSubscriptionApi();
