import { z } from "zod";

export const retryChargeResponseSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("PAID") }),
  z.object({ outcome: z.literal("DECLINED") }),
  z.object({
    outcome: z.literal("CONFIRM"),
    pageUrl: z.string().url(),
    expiresAt: z.union([z.string(), z.date()]).pipe(z.coerce.date()),
  }),
  z.object({ outcome: z.literal("IN_PROGRESS") }),
]);
