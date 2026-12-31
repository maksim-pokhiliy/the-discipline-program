import { type HeldTransaction, holdTransaction } from "./concurrency";
import { cleanupRaw } from "./helpers";

const POLL_INTERVAL_MS = 10;

const countWaiters = async (queryPart: string): Promise<number> => {
  const [activity] = await cleanupRaw.$queryRaw<{ waiting: number }[]>`
    select count(*)::int as waiting
    from pg_stat_activity
    where datname = current_database()
      and wait_event_type = 'Lock'
      and query like ${`%${queryPart}%`}`;

  return activity?.waiting ?? 0;
};

export const untilAllWait = async (
  operations: Promise<unknown>[],
  queryPart: string,
): Promise<void> => {
  const settled: Promise<unknown>[] = [];

  for (const operation of operations) {
    const markSettled = (): void => {
      settled.push(operation);
    };

    operation.then(markSettled, markSettled);
  }

  while ((await countWaiters(queryPart)) < operations.length) {
    if (settled.length > 0) {
      await Promise.all(settled);

      throw new Error("an operation ended without waiting for the held lock");
    }

    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
};

export const listLockWaiters = async (): Promise<number[]> => {
  const waiters = await cleanupRaw.$queryRaw<{ pid: number }[]>`
    select pid
    from pg_stat_activity
    where datname = current_database()
      and wait_event_type = 'Lock'`;

  return waiters.map(({ pid }) => pid);
};

export const untilWaitsOrEnds = async (
  operation: Promise<unknown>,
  waitingBefore: number[],
  limitMs: number,
): Promise<void> => {
  const deadline = Date.now() + limitMs;
  let hasEnded = false;

  const markEnded = (): void => {
    hasEnded = true;
  };

  operation.then(markEnded, markEnded);

  while (!hasEnded && Date.now() < deadline) {
    const waiting = await listLockWaiters();

    if (waiting.some((pid) => !waitingBefore.includes(pid))) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
};

export const holdAthleteLock = (userId: string): Promise<HeldTransaction> =>
  holdTransaction(
    (tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing-purchase:${userId}`}))`,
  );
