import { type TxClient } from "../../db/tx";

const SHORTEST_WAIT_MS = 1;

export type LockBudget = { limitNextWait: (parts?: number) => Promise<void> };

export const startLockBudget = (tx: Pick<TxClient, "$executeRaw">, totalMs: number): LockBudget => {
  const startedAt = performance.now();

  return {
    limitNextWait: async (parts = 1) => {
      const leftMs = totalMs - (performance.now() - startedAt);
      const waitMs = Math.max(SHORTEST_WAIT_MS, Math.floor(leftMs / parts));

      await tx.$executeRaw`SELECT set_config('lock_timeout', ${String(waitMs)}, true)`;
    },
  };
};
