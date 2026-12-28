import { type TxClient } from "../../db/tx";
import type { PurchaseState } from "../../infrastructure/payment";
import { notImplemented } from "../../utils";

export type RefundReading = { kind: "NONE" } | { kind: "PARTIAL" | "FULL"; returnedCents: number };

export type RecordRefundInput = {
  purchaseId: string;
  state: PurchaseState;
  now: Date;
};

const toReturnReading = (returnedCents: number, amountCents: number): RefundReading => ({
  kind: returnedCents < amountCents ? "PARTIAL" : "FULL",
  returnedCents,
});

export const readRefund = ({
  status,
  amountCents,
  returnedCents,
}: PurchaseState): RefundReading => {
  const toldCents = returnedCents ?? 0;

  if (status === "REFUNDED") {
    return toReturnReading(toldCents === 0 ? amountCents : toldCents, amountCents);
  }

  return status === "SUCCEEDED" && toldCents > 0
    ? toReturnReading(toldCents, amountCents)
    : { kind: "NONE" };
};

export const recordRefund = async (_tx: TxClient, _input: RecordRefundInput): Promise<void> =>
  notImplemented("recordRefund");
