import { z } from "zod";

import { Currency, periodSchema } from "../../../common";

import { subscriptionClosedReasonSchema, subscriptionStatusSchema } from "./subscription.schema";

export const subscriptionIdParamsSchema = z.object({ subscriptionId: z.string().cuid() });

export const currentPriceSchema = periodSchema.extend({
  id: z.string().cuid(),
  amountCents: z.number().int(),
  currency: z.nativeEnum(Currency),
  isAutoRenewOffered: z.boolean(),
});

export const athleteSubscriptionSchema = z.object({
  id: z.string().cuid(),
  productId: z.string().cuid(),
  productTitle: z.string(),
  status: subscriptionStatusSchema,
  autoRenew: z.boolean(),
  currentPeriodStart: z.coerce.date(),
  currentPeriodEnd: z.coerce.date(),
  graceEndsAt: z.coerce.date().nullable(),
  canceledAt: z.coerce.date().nullable(),
  endedAt: z.coerce.date().nullable(),
  currentPrice: currentPriceSchema.nullable(),
  isAccessOpen: z.boolean(),
  canCancel: z.boolean(),
  canPay: z.boolean(),
  canRetryCharge: z.boolean(),
  retriesLeft: z.number().int().nonnegative(),
  closedReason: subscriptionClosedReasonSchema.nullable(),
  enrolledPlanIds: z.array(z.string().cuid()),
});

export const athleteSubscriptionsResponseSchema = z.object({
  subscriptions: z.array(athleteSubscriptionSchema),
});
