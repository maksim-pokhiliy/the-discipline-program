import { type Prisma } from "@prisma/client";

import { AppError } from "@repo/errors";

import { cleanupRaw } from "./helpers";

const HELD_TRANSACTION_TIMEOUT_MS = 20_000;
const LOCK_POLL_INTERVAL_MS = 10;

export type Clock = {
  now: () => Date;
  set: (instant: Date) => void;
  advance: (ms: number) => void;
};

export const createClock = (start: Date): Clock => {
  let current = start;

  return {
    now: () => new Date(current),
    set: (instant) => {
      current = instant;
    },
    advance: (ms) => {
      current = new Date(current.getTime() + ms);
    },
  };
};

export type Gate = {
  pass: () => Promise<void>;
  reached: Promise<void>;
  open: () => void;
};

export const createGate = (): Gate => {
  let markReached: () => void = () => undefined;
  let open: () => void = () => undefined;
  const reached = new Promise<void>((resolve) => {
    markReached = resolve;
  });
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });

  return {
    pass: () => {
      markReached();

      return opened;
    },
    reached,
    open: () => open(),
  };
};

export const createBarrier = (size: number): (() => Promise<void>) => {
  const gate = createGate();
  let arrivals = 0;

  return () => {
    arrivals += 1;

    if (arrivals >= size) {
      gate.open();
    }

    return gate.pass();
  };
};

export type Outcome<T> =
  | { kind: "answered"; answer: T }
  | {
      kind: "refused";
      code: string;
      statusCode: number;
      message: string;
      details: Record<string, unknown> | undefined;
    };

export const outcomeOf = async <T>(operation: Promise<T>): Promise<Outcome<T>> => {
  try {
    return { kind: "answered", answer: await operation };
  } catch (error) {
    if (!(error instanceof AppError)) {
      throw error;
    }

    const { code, statusCode, message, details } = error;

    return { kind: "refused", code, statusCode, message, details };
  }
};

export const answersOf = <T>(outcomes: Outcome<T>[]): T[] =>
  outcomes.flatMap((outcome) => (outcome.kind === "answered" ? [outcome.answer] : []));

export const refusalCodesOf = <T>(outcomes: Outcome<T>[]): string[] =>
  outcomes.flatMap((outcome) => (outcome.kind === "refused" ? [outcome.code] : []));

export const untilSettled = (operations: Promise<unknown>[], count: number): Promise<void> =>
  new Promise((resolve) => {
    let settled = 0;

    const markSettled = (): void => {
      settled += 1;

      if (settled >= count) {
        resolve();
      }
    };

    for (const operation of operations) {
      operation.then(markSettled, markSettled);
    }
  });

export type HeldTransaction = { commit: () => Promise<void> };

export const holdTransaction = async (
  work: (tx: Prisma.TransactionClient) => Promise<unknown>,
): Promise<HeldTransaction> => {
  const gate = createGate();
  const transaction = cleanupRaw.$transaction(
    async (tx) => {
      await work(tx);
      await gate.pass();
    },
    { timeout: HELD_TRANSACTION_TIMEOUT_MS },
  );

  await Promise.race([gate.reached, transaction]);

  return {
    commit: async () => {
      gate.open();
      await transaction;
    },
  };
};

const countLockWaiters = async (table: string): Promise<number> => {
  const [activity] = await cleanupRaw.$queryRaw<{ waiting: number }[]>`
    select count(*)::int as waiting
    from pg_stat_activity
    where datname = current_database()
      and wait_event_type = 'Lock'
      and query like ${`%${table}%`}`;

  return activity?.waiting ?? 0;
};

export const untilBlockedOrSettled = async (
  table: string,
  operation: Promise<unknown>,
): Promise<"blocked" | "settled"> => {
  let isSettled = false;

  const markSettled = (): void => {
    isSettled = true;
  };

  operation.then(markSettled, markSettled);

  while (!isSettled) {
    if ((await countLockWaiters(table)) > 0) {
      return "blocked";
    }

    await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_INTERVAL_MS));
  }

  return "settled";
};
