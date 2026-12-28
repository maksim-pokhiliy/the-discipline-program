import type { PurchaseState } from "../../infrastructure/payment";
import { notImplemented } from "../../utils";

export type RecordPaymentInput = {
  purchaseId: string;
  state: PurchaseState;
  now: Date;
};

export type PaymentRecordOutcome = {
  hasPeriod: boolean;
  isNew: boolean;
  productId: string;
};

export const recordPayment = async (_input: RecordPaymentInput): Promise<PaymentRecordOutcome> =>
  notImplemented("recordPayment");
