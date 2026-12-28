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

export const startPurchaseResponseSchema = z.union([
  z.object({
    pageUrl: z.string().url(),
    expiresAt: z.union([z.string(), z.date()]).pipe(z.coerce.date()),
    alreadyPaid: z.array(alreadyPaidPlanSchema),
  }),
  z.object({
    pageUrl: z.null(),
    expiresAt: z.null(),
    alreadyPaid: z.array(alreadyPaidPlanSchema),
  }),
]);
