import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { baseEnv } from "@repo/env/base";

import { type TxClient } from "../../db/tx";

import { startLockBudget } from "./lock-budget";

const BUDGET_MS = 700;

const oneConnection = new URL(baseEnv.DATABASE_URL);

oneConnection.searchParams.set("connection_limit", "1");

const client = new PrismaClient({ datasourceUrl: oneConnection.toString() });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "performance", "hrtime"] });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await client.$disconnect();
});

const readTimeout = async (from: Pick<TxClient, "$queryRaw">): Promise<string | undefined> => {
  const [row] = await from.$queryRaw<{ timeout: string }[]>`
    SELECT current_setting('lock_timeout') AS timeout
  `;

  return row?.timeout;
};

describe("startLockBudget", () => {
  it("gives the next wait what is left of the whole", async () => {
    const seen = await client.$transaction(async (tx) => {
      const { limitNextWait } = startLockBudget(tx, BUDGET_MS);

      await limitNextWait();

      const first = await readTimeout(tx);

      vi.advanceTimersByTime(500);
      await limitNextWait();

      return [first, await readTimeout(tx)];
    });

    expect(seen).toEqual(["700ms", "200ms"]);
  });

  it("divides what is left between the statements that share it", async () => {
    const seen = await client.$transaction(async (tx) => {
      const { limitNextWait } = startLockBudget(tx, BUDGET_MS);

      vi.advanceTimersByTime(100);
      await limitNextWait(2);

      return readTimeout(tx);
    });

    expect(seen).toBe("300ms");
  });

  it("never lifts the bound when nothing is left", async () => {
    const seen = await client.$transaction(async (tx) => {
      const { limitNextWait } = startLockBudget(tx, BUDGET_MS);

      vi.advanceTimersByTime(BUDGET_MS);
      await limitNextWait();

      const atTheEnd = await readTimeout(tx);

      vi.advanceTimersByTime(5_000);
      await limitNextWait(2);

      return [atTheEnd, await readTimeout(tx)];
    });

    expect(seen).toEqual(["1ms", "1ms"]);
  });

  it("is gone from the connection after the transaction", async () => {
    const before = await readTimeout(client);
    const within = await client.$transaction(async (tx) => {
      await startLockBudget(tx, BUDGET_MS).limitNextWait();

      return readTimeout(tx);
    });

    expect(within).toBe("700ms");
    expect(await readTimeout(client)).toBe(before);
  });
});
