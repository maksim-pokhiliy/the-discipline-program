import { type TxClient } from "../../db/tx";

export type LockBudget = { limitNextWait: (parts?: number) => Promise<void> };

export const startLockBudget = (
  _tx: Pick<TxClient, "$executeRaw">,
  _totalMs: number,
): LockBudget => {
  throw new Error("startLockBudget is not implemented");
};
