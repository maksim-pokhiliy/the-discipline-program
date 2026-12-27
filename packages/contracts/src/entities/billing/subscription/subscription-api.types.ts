import { type z } from "zod";

import {
  type athleteSubscriptionSchema,
  type athleteSubscriptionsResponseSchema,
  type currentPriceSchema,
  type subscriptionIdParamsSchema,
} from "./subscription-api.schema";

export type SubscriptionIdParams = z.infer<typeof subscriptionIdParamsSchema>;
export type CurrentPrice = z.infer<typeof currentPriceSchema>;
export type AthleteSubscription = z.infer<typeof athleteSubscriptionSchema>;
export type AthleteSubscriptionsResponse = z.infer<typeof athleteSubscriptionsResponseSchema>;
