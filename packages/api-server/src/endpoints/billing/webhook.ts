import { AppError, InternalServerError, UnauthorizedError } from "@repo/errors";
import { logger } from "@repo/shared";

import type { PaymentPort, PurchaseState, SignedWebhook } from "../../infrastructure/payment";

import { reportBillingProblem } from "./billing-report";
import { type SettlementDeps, settlementFailureCodeOf, settlePayment } from "./payment-settlement";
import { movePurchase } from "./purchase-claim";
import {
  failWebhookEvent,
  finishWebhookEvent,
  type RecordedWebhookEvent,
  recordWebhookEvent,
} from "./webhook-ledger";

export type BillingWebhookDeps = {
  getPayment: () => PaymentPort;
  now?: (() => Date) | undefined;
};

export type BillingWebhookApi = {
  receive(webhook: SignedWebhook): Promise<void>;
};

type MessageError = Parameters<typeof finishWebhookEvent>[2];

const settleMessage = async (
  deps: SettlementDeps,
  { id: eventId, purchaseId }: RecordedWebhookEvent,
  { providerRef, status }: PurchaseState,
): Promise<MessageError> => {
  const outcome =
    purchaseId === null
      ? "UNKNOWN_PURCHASE"
      : await settlePayment(deps, { purchaseId, providerRef, toldStatus: status });

  if (outcome === "UNKNOWN_PURCHASE") {
    logger.warn("billing.webhook.unknown_purchase", { eventId, providerRef });

    return outcome;
  }

  return outcome === "INVOICE_MISMATCH" ? outcome : null;
};

const workMessage = async (
  deps: SettlementDeps,
  event: RecordedWebhookEvent,
  state: PurchaseState,
): Promise<MessageError> => {
  const { purchaseId } = event;
  const { status, providerRef } = state;

  switch (status) {
    case "SUCCEEDED":
    case "REFUNDED":
      return settleMessage(deps, event, state);
    case "EXPIRED":
      if (purchaseId !== null) {
        await movePurchase(purchaseId, { from: "OPEN", providerRef, to: { stage: "CLOSED" } });
      }

      return null;
    case "AWAITING_PAYMENT":
    case "PROCESSING":
    case "HELD":
    case "FAILED":
      return null;
  }
};

const markFailed = async (eventId: string, error: unknown): Promise<void> => {
  try {
    await failWebhookEvent(eventId, settlementFailureCodeOf(error));
  } catch (markError) {
    reportBillingProblem("billing.webhook.not_marked", { eventId }, markError);
  }
};

const toServerError = (eventId: string, error: unknown): unknown =>
  error instanceof AppError && error.statusCode < 500
    ? new InternalServerError("The message could not be worked", { eventId, code: error.code })
    : error;

export const createBillingWebhookApi = ({
  getPayment,
  now = () => new Date(),
}: BillingWebhookDeps): BillingWebhookApi => ({
  receive: async (webhook) => {
    const receivedAt = now();
    const payment = getPayment();

    if (!(await payment.verifyWebhook(webhook))) {
      throw new UnauthorizedError("The signature of the message is not valid");
    }

    const { rawBody } = webhook;
    const state = payment.parseWebhook(rawBody);
    const event = await recordWebhookEvent({ rawBody, state, now: receivedAt });

    if (event.isProcessed) {
      return;
    }

    try {
      const error = await workMessage({ payment, now }, event, state);

      await finishWebhookEvent(event.id, now(), error);
    } catch (error) {
      await markFailed(event.id, error);

      throw toServerError(event.id, error);
    }
  },
});
