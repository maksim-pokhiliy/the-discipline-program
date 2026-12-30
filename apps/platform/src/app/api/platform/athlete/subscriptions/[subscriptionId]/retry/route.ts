import { createAuthActionHandler, RATE_LIMIT_TIER, withAuthRateLimit } from "@repo/api-routes";
import { billingEmailApi, billingRetryApi } from "@repo/api-server/billing";
import {
  retryChargeResponseSchema,
  subscriptionIdParamsSchema,
} from "@repo/contracts/billing/subscription";

import { afterAnswer } from "@app/lib/server/after-answer";
import { withAthleteAuth } from "@app/lib/server/auth";

export const maxDuration = 300;

export const POST = withAthleteAuth(
  withAuthRateLimit(
    createAuthActionHandler(
      (userId, { subscriptionId }) => {
        afterAnswer(() => billingEmailApi.sendSoon());

        return billingRetryApi.retry(userId, subscriptionId);
      },
      subscriptionIdParamsSchema,
      retryChargeResponseSchema,
    ),
    RATE_LIMIT_TIER.API,
  ),
);
