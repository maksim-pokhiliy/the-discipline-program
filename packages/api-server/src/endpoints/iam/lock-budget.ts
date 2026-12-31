import { type TxClient } from "../../db/tx";

const SHORTEST_WAIT_MS = 1;
const OWN_WORK_MS = 100;

export type LockBudget = {
  limitNextWait: (parts?: number) => Promise<void>;
  liftStatementLimit: () => Promise<void>;
};

const limitStatements = (
  tx: Pick<TxClient, "$executeRaw">,
  { waitMs, statementMs }: { waitMs: number; statementMs: number },
): Promise<number> => tx.$executeRaw`
  SELECT
    set_config(
      'lock_budget.statement_timeout_before',
      COALESCE(
        NULLIF(current_setting('lock_budget.statement_timeout_before', true), ''),
        current_setting('statement_timeout')
      ),
      true
    ),
    set_config('lock_timeout', ${String(waitMs)}, true),
    set_config('statement_timeout', ${String(statementMs)}, true)
`;

export const startLockBudget = (tx: Pick<TxClient, "$executeRaw">, totalMs: number): LockBudget => {
  const startedAt = performance.now();

  return {
    limitNextWait: async (parts = 1) => {
      const leftMs = totalMs - (performance.now() - startedAt);
      const waitMs = Math.max(SHORTEST_WAIT_MS, Math.floor(leftMs / parts));

      await limitStatements(tx, { waitMs, statementMs: waitMs + Math.floor(OWN_WORK_MS / parts) });
    },
    liftStatementLimit: async () => {
      await tx.$executeRaw`
        SELECT set_config(
          'statement_timeout',
          COALESCE(
            NULLIF(current_setting('lock_budget.statement_timeout_before', true), ''),
            current_setting('statement_timeout')
          ),
          true
        )
      `;
    },
  };
};
