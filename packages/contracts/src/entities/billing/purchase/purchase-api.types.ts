import { type z } from "zod";

import {
  type alreadyPaidPlanSchema,
  type startPurchaseRequestSchema,
  type startPurchaseResponseSchema,
} from "./purchase-api.schema";

export type StartPurchaseRequest = z.infer<typeof startPurchaseRequestSchema>;
export type AlreadyPaidPlan = z.infer<typeof alreadyPaidPlanSchema>;
export type StartPurchaseResponse = z.infer<typeof startPurchaseResponseSchema>;
