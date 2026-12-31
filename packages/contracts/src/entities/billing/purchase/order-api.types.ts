import { type z } from "zod";

import {
  type fixOrderEmailRequestSchema,
  type fixOrderEmailResponseSchema,
  type orderIdParamsSchema,
  type orderStatusRequestSchema,
  type orderStatusResponseSchema,
  type sendOrderLetterRequestSchema,
  type sendOrderLetterResponseSchema,
  type startOrderRequestSchema,
  type startOrderResponseSchema,
} from "./order-api.schema";

export type StartOrderRequest = z.infer<typeof startOrderRequestSchema>;
export type StartOrderResponse = z.infer<typeof startOrderResponseSchema>;
export type OrderStatusRequest = z.infer<typeof orderStatusRequestSchema>;
export type OrderStatusResponse = z.infer<typeof orderStatusResponseSchema>;
export type FixOrderEmailRequest = z.infer<typeof fixOrderEmailRequestSchema>;
export type FixOrderEmailResponse = z.infer<typeof fixOrderEmailResponseSchema>;
export type SendOrderLetterRequest = z.infer<typeof sendOrderLetterRequestSchema>;
export type SendOrderLetterResponse = z.infer<typeof sendOrderLetterResponseSchema>;
export type OrderIdParams = z.infer<typeof orderIdParamsSchema>;
