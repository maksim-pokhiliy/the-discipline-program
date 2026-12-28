import type { PaymentPort, PurchaseState, PurchaseStatus } from "../../infrastructure/payment";
import { notImplemented } from "../../utils";

export type SettlementDeps = {
  payment: PaymentPort;
  now: () => Date;
};

export type SettlementTarget = {
  purchaseId: string;
  providerRef: string;
  toldStatus: PurchaseStatus | null;
};

export type SettlementOutcome =
  | "APPLIED"
  | "REFUNDED"
  | "CLOSED"
  | "NOTHING_DUE"
  | "UNKNOWN_PURCHASE"
  | "INVOICE_MISMATCH";

export const settlePayment = async (
  _deps: SettlementDeps,
  _target: SettlementTarget,
): Promise<SettlementOutcome> => notImplemented("settlePayment");

export const applyInvoiceState = async (
  _deps: SettlementDeps,
  _purchaseId: string,
  _state: PurchaseState,
): Promise<SettlementOutcome> => notImplemented("applyInvoiceState");
