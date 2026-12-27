import {
  type AthleteSubscription,
  type AthleteSubscriptionsResponse,
} from "@repo/contracts/billing/subscription";

import { notImplemented } from "../../utils/not-implemented";

export type BillingSubscriptionDeps = {
  now?: (() => Date) | undefined;
};

export type BillingSubscriptionApi = {
  list(userId: string): Promise<AthleteSubscriptionsResponse>;
  cancel(userId: string, subscriptionId: string): Promise<AthleteSubscription>;
};

export const createBillingSubscriptionApi = (
  _deps: BillingSubscriptionDeps = {},
): BillingSubscriptionApi => ({
  list: async (_userId) => notImplemented("billingSubscriptionApi.list"),
  cancel: async (_userId, _subscriptionId) => notImplemented("billingSubscriptionApi.cancel"),
});
