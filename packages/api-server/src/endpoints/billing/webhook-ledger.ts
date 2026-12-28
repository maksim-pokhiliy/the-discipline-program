import { type TxClient } from "../../db/tx";
import type { PurchaseState, PurchaseStatus } from "../../infrastructure/payment";
import { notImplemented } from "../../utils";

export type RecordWebhookEventInput = {
  rawBody: string;
  state: PurchaseState;
  now: Date;
};

export type RecordedWebhookEvent = {
  id: string;
  purchaseId: string | null;
  isProcessed: boolean;
};

export type UnfinishedInvoice = {
  purchaseId: string;
  providerRef: string;
  toldStatus: PurchaseStatus;
};

export const recordWebhookEvent = async (
  _input: RecordWebhookEventInput,
): Promise<RecordedWebhookEvent> => notImplemented("recordWebhookEvent");

export const finishWebhookEvent = async (
  _eventId: string,
  _now: Date,
  _error: "UNKNOWN_PURCHASE" | "INVOICE_MISMATCH" | null,
): Promise<void> => notImplemented("finishWebhookEvent");

export const failWebhookEvent = async (_eventId: string, _error: string): Promise<void> =>
  notImplemented("failWebhookEvent");

export const finishEventsOfPurchase = async (
  _purchaseId: string,
  _receivedBefore: Date,
  _now: Date,
): Promise<void> => notImplemented("finishEventsOfPurchase");

export const readToldPaymentInstant = async (
  _tx: TxClient,
  _purchaseId: string,
  _providerRef: string,
): Promise<Date | null> => notImplemented("readToldPaymentInstant");

export const readUnfinishedInvoices = async (_userId: string): Promise<UnfinishedInvoice[]> =>
  notImplemented("readUnfinishedInvoices");
