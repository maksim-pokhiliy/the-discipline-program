import { createAuthPostHandler, RATE_LIMIT_TIER, withAuthRateLimit } from "@repo/api-routes";
import { billingEmailApi, billingPurchaseApi } from "@repo/api-server/billing";
import {
  startPurchaseRequestSchema,
  startPurchaseResponseSchema,
} from "@repo/contracts/billing/purchase";

import { afterAnswer } from "@app/lib/server/after-answer";
import { withAthleteAuth } from "@app/lib/server/auth";

export const maxDuration = 300;

export const POST = withAthleteAuth(
  withAuthRateLimit(
    createAuthPostHandler(
      (userId, data) => {
        afterAnswer(() => billingEmailApi.sendSoon());

        return billingPurchaseApi.start(userId, data);
      },
      startPurchaseRequestSchema,
      startPurchaseResponseSchema,
    ),
    RATE_LIMIT_TIER.API,
  ),
);
