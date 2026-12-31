import {
  type FixOrderEmailRequest,
  type FixOrderEmailResponse,
  type OrderStatusResponse,
  type SendOrderLetterResponse,
  type StartOrderRequest,
  type StartOrderResponse,
} from "@repo/contracts/billing/purchase";

import type { PaymentPort } from "../../infrastructure/payment";

import { askBankAbout, readOrderStatus } from "./order-answers";
import { openOrderForAthlete } from "./order-checkout";
import { fixOrderEmail, sendOrderLetter, sendOrderLetterByLink } from "./order-email-fix";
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
  readLanguage(orderId: string): Promise<string | null>;
};

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export const createBillingOrderApi = ({
  getPayment,
  now = () => new Date(),
  wait = pause,
}: BillingOrderDeps): BillingOrderApi => ({
  start: (request) => startOrder({ getPayment, now }, request),
  readStatus: (secret) => readOrderStatus(secret, now()),
  askBank: (secret) => askBankAbout({ getPayment, now }, secret),
  fixEmail: (request) => fixOrderEmail(request, now()),
  sendLetter: (secret) => sendOrderLetter(secret, now()),
  sendLetterByLink: (inviteToken) => sendOrderLetterByLink(inviteToken, now()),
  openForAthlete: (orderId, userId) =>
    openOrderForAthlete({ getPayment, now, wait }, orderId, userId),
  readLanguage: async () => {
    throw new Error("billingOrderApi.readLanguage is not implemented");
  },
});
