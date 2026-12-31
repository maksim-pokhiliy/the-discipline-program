import { type TxClient } from "../../db/tx";
import { notImplemented } from "../../utils";

export const oweLetterAgainInTx = async (
  _tx: TxClient,
  _purchaseId: string,
  _now: Date,
): Promise<void> => notImplemented("oweLetterAgainInTx");
