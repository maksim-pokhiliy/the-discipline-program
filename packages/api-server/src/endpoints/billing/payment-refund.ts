import { type TxClient } from "../../db/tx";
import type { PurchaseState } from "../../infrastructure/payment";
import { notImplemented } from "../../utils";

export type RefundReading = { kind: "NONE" } | { kind: "PARTIAL" | "FULL"; returnedCents: number };

export type RecordRefundInput = {
  purchaseId: string;
  state: PurchaseState;
  now: Date;
};

export const readRefund = (_state: PurchaseState): RefundReading => notImplemented("readRefund");

export const recordRefund = async (_tx: TxClient, _input: RecordRefundInput): Promise<void> =>
  notImplemented("recordRefund");
