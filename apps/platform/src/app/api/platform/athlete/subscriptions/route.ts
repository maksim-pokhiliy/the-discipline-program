import { createAuthGetHandler, RATE_LIMIT_TIER, withAuthRateLimit } from "@repo/api-routes";
import { billingSubscriptionApi } from "@repo/api-server/billing";
import { athleteSubscriptionsResponseSchema } from "@repo/contracts/billing/subscription";

import { withAthleteAuth } from "@app/lib/server/auth";

export const GET = withAthleteAuth(
  withAuthRateLimit(
    createAuthGetHandler(
      (userId) => billingSubscriptionApi.list(userId),
      athleteSubscriptionsResponseSchema,
    ),
    RATE_LIMIT_TIER.API,
  ),
);
