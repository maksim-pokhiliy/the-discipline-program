import { z } from "zod";

export const startPurchaseRequestSchema = z
  .object({
    priceId: z.string().cuid(),
    autoRenew: z.boolean(),
  })
  .strict();

export const alreadyPaidPlanSchema = z.object({
  planId: z.string().cuid(),
  planName: z.string(),
  subscriptionId: z.string().cuid(),
  productId: z.string().cuid(),
  productTitle: z.string(),
});

export const startPurchaseResponseSchema = z.object({
  pageUrl: z.string().url(),
  expiresAt: z.coerce.date(),
  alreadyPaid: z.array(alreadyPaidPlanSchema),
});
