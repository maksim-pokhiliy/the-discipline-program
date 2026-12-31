import {
  type FixOrderEmailRequest,
  type FixOrderEmailResponse,
  type OrderStatusResponse,
  type SendOrderLetterResponse,
  type StartOrderRequest,
  type StartOrderResponse,
} from "@repo/contracts/billing/purchase";

import type { PaymentPort } from "../../infrastructure/payment";
import { notImplemented } from "../../utils";

import { startOrder } from "./order-start";

export type BillingOrderDeps = {
  getPayment: () => PaymentPort;
  now?: (() => Date) | undefined;
  wait?: ((ms: number) => Promise<void>) | undefined;
};

export type BillingOrderApi = {
  start(request: StartOrderRequest): Promise<StartOrderResponse>;
  readStatus(secret: string): Promise<OrderStatusResponse>;
  askBank(secret: string): Promise<void>;
  fixEmail(request: FixOrderEmailRequest): Promise<FixOrderEmailResponse>;
  sendLetter(secret: string): Promise<SendOrderLetterResponse>;
  sendLetterByLink(inviteToken: string): Promise<void>;
  openForAthlete(orderId: string, userId: string): Promise<{ location: string }>;
};

export const createBillingOrderApi = ({
  getPayment,
  now = () => new Date(),
}: BillingOrderDeps): BillingOrderApi => ({
  start: (request) => startOrder({ getPayment, now }, request),
  readStatus: async () => notImplemented("billingOrderApi.readStatus"),
  askBank: async () => notImplemented("billingOrderApi.askBank"),
  fixEmail: async () => notImplemented("billingOrderApi.fixEmail"),
  sendLetter: async () => notImplemented("billingOrderApi.sendLetter"),
  sendLetterByLink: async () => notImplemented("billingOrderApi.sendLetterByLink"),
  openForAthlete: async () => notImplemented("billingOrderApi.openForAthlete"),
});
