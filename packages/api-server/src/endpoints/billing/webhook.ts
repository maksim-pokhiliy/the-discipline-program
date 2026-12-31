import { ConflictError, UnauthorizedError } from "@repo/errors";
import { logger } from "@repo/shared";

import type { PaymentPort, PurchaseState, SignedWebhook } from "../../infrastructure/payment";

import { reportBillingProblem, toServerError } from "./billing-report";
import { closeOrder } from "./order-record";
import {
  finishIncludedEvents,
  type SettlementDeps,
  settlementFailureCodeOf,
  type SettlementOutcome,
  type StatusReading,
} from "./payment-confirmation";
import { settleDeclined, settlePayment } from "./payment-settlement";
import { closeOpenPurchase } from "./purchase-claim";
import { holdInvoice } from "./renewal-invoice";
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

const isGenuine = async (payment: PaymentPort, webhook: SignedWebhook): Promise<boolean> => {
  try {
    return await payment.verifyWebhook(webhook);
  } catch (error) {
    throw toServerError(error);
  }
};

const messageErrorOf = (outcome: SettlementOutcome): MessageError =>
  outcome === "UNKNOWN_PURCHASE" || outcome === "INVOICE_MISMATCH" ? outcome : null;

const isInvoiceHeldElsewhere = (error: unknown): boolean =>
  error instanceof ConflictError && error.details?.field === "providerRef";

const holdToldInvoice = async (
  { id: eventId, purchaseId, isRenewal }: RecordedWebhookEvent,
  { providerRef }: PurchaseState,
): Promise<void> => {
  if (purchaseId === null || !isRenewal) {
    return;
  }

  try {
    await holdInvoice(purchaseId, providerRef);
  } catch (error) {
    if (!isInvoiceHeldElsewhere(error)) {
      throw error;
    }

    logger.warn("billing.webhook.invoice_held_elsewhere", { eventId, purchaseId, providerRef });
  }
};

const settleMessage = async (
  deps: SettlementDeps,
  { id: eventId, purchaseId }: RecordedWebhookEvent,
  { providerRef, status: toldStatus, returnedCents }: PurchaseState,
): Promise<MessageError> => {
  const outcome =
    purchaseId === null
      ? "UNKNOWN_PURCHASE"
      : await settlePayment(deps, {
          purchaseId,
          providerRef,
          toldStatus,
          toldReturnedCents: returnedCents ?? 0,
        });

  if (outcome === "UNKNOWN_PURCHASE") {
    logger.warn("billing.webhook.unknown_purchase", { eventId, providerRef });
  }

  return messageErrorOf(outcome);
};

const closeToldPage = async (
  { now }: Pick<SettlementDeps, "now">,
  purchaseId: string,
  reading: StatusReading,
): Promise<void> => {
  const { providerRef } = reading.state;

  await closeOpenPurchase(purchaseId, providerRef);

  if (await closeOrder(purchaseId, providerRef)) {
    await finishIncludedEvents(purchaseId, reading, now());
  }
};

const workMessage = async (
  deps: SettlementDeps,
  event: RecordedWebhookEvent,
  { state, readAt }: StatusReading,
): Promise<MessageError> => {
  const { purchaseId } = event;
  const { status, providerRef } = state;

  switch (status) {
    case "SUCCEEDED":
    case "REFUNDED":
      return settleMessage(deps, event, state);
    case "EXPIRED":
      if (purchaseId !== null) {
        await closeToldPage(deps, purchaseId, { state, readAt });
      }

      return null;
    case "FAILED":
      return purchaseId === null
        ? null
        : messageErrorOf(await settleDeclined(deps, purchaseId, providerRef));
    case "AWAITING_PAYMENT":
    case "PROCESSING":
    case "HELD":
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

const reportFailed = ({ id: eventId, purchaseId }: RecordedWebhookEvent, error: unknown): void => {
  const ids = purchaseId === null ? { eventId } : { eventId, purchaseId };

  reportBillingProblem("billing.webhook.failed", ids, error);
};

export const createBillingWebhookApi = ({
  getPayment,
  now = () => new Date(),
}: BillingWebhookDeps): BillingWebhookApi => ({
  receive: async (webhook) => {
    const receivedAt = now();
    const payment = getPayment();

    if (!(await isGenuine(payment, webhook))) {
      throw new UnauthorizedError("The signature of the message is not valid");
    }

    const { rawBody } = webhook;
    const state = payment.parseWebhook(rawBody);
    const event = await recordWebhookEvent({ rawBody, state, now: receivedAt });

    if (event.isProcessed) {
      return;
    }

    try {
      await holdToldInvoice(event, state);

      const error = await workMessage({ payment, now }, event, {
        state,
        readAt: receivedAt,
      });

      await finishWebhookEvent(event.id, now(), error);
    } catch (error) {
      reportFailed(event, error);
      await markFailed(event.id, error);

      throw toServerError(error);
    }
  },
});
