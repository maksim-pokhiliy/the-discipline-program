import { createAuthActionHandler, RATE_LIMIT_TIER, withAuthRateLimit } from "@repo/api-routes";
import { billingSubscriptionApi } from "@repo/api-server/billing";
import {
  athleteSubscriptionSchema,
  subscriptionIdParamsSchema,
} from "@repo/contracts/billing/subscription";

import { withAthleteAuth } from "@app/lib/server/auth";

export const POST = withAthleteAuth(
  withAuthRateLimit(
    createAuthActionHandler(
      (userId, { subscriptionId }) => billingSubscriptionApi.cancel(userId, subscriptionId),
      subscriptionIdParamsSchema,
      athleteSubscriptionSchema,
    ),
    RATE_LIMIT_TIER.API,
  ),
);
