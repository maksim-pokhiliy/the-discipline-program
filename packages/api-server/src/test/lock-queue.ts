import { type HeldTransaction, holdTransaction, type Outcome, outcomeOf } from "./concurrency";
import { cleanupRaw } from "./helpers";

const POLL_MS = 5;
const CLIENT_ATTEMPTS = 3;
const TIMED_OUT = 503;

export const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const readWaiters = async (): Promise<Set<number>> => {
  const rows = await cleanupRaw.$queryRaw<{ pid: number }[]>`
    SELECT pid FROM pg_stat_activity
    WHERE datname = current_database() AND wait_event_type = 'Lock'
  `;

  return new Set(rows.map(({ pid }) => pid));
};

type Started<T> = {
  settled: Promise<unknown>;
  end: () => Promise<Outcome<T>>;
  isOver: () => boolean;
};

const startWork = <T>(operation: () => Promise<T>): Started<T> => {
  let isOver = false;
  const running = operation();
  const settled = Promise.allSettled([running]).then(() => {
    isOver = true;
  });

  return { settled, end: () => outcomeOf(running), isOver: () => isOver };
};

const untilWaitsOrEnds = async (
  started: Pick<Started<unknown>, "isOver">,
  waitedBefore: Set<number>,
): Promise<void> => {
  while (!started.isOver()) {
    const waiters = [...(await readWaiters())];

    if (waiters.some((pid) => !waitedBefore.has(pid))) {
      return;
    }

    await pause(POLL_MS);
  }
};

export const startAndWait = async <T>(operation: () => Promise<T>): Promise<Started<T>> => {
  const waitedBefore = await readWaiters();
  const started = startWork(operation);

  await untilWaitsOrEnds(started, waitedBefore);

  return started;
};

export const raceBehind = async (
  held: HeldTransaction,
  operations: (() => Promise<unknown>)[],
): Promise<Outcome<unknown>[]> => {
  const started: Started<unknown>[] = [];

  try {
    for (const operation of operations) {
      started.push(await startAndWait(operation));
    }
  } finally {
    await held.commit();
  }

  await Promise.all(started.map(({ settled }) => settled));

  return Promise.all(started.map(({ end }) => end()));
};

export const holdLinksOf = (userId: string): Promise<HeldTransaction> =>
  holdTransaction(
    (tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`resend:${userId}`}))`,
  );

export const holdPerson = (userId: string): Promise<HeldTransaction> =>
  holdTransaction((tx) => tx.$executeRaw`SELECT 1 FROM users WHERE id = ${userId} FOR UPDATE`);

export const holdAdminsLock = (): Promise<HeldTransaction> =>
  holdTransaction(
    (tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admin-role-mutation'))`,
  );

const isTimedOut = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "statusCode" in error &&
  error.statusCode === TIMED_OUT;

export const asAdminClient = async <T>(operation: () => Promise<T>): Promise<T> => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isTimedOut(error) || attempt === CLIENT_ATTEMPTS) {
        throw error;
      }
    }
  }
};
