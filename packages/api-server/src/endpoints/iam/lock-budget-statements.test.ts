import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { baseEnv } from "@repo/env/base";

import { type TxClient } from "../../db/tx";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import { createAdminOf } from "../../test/changed-address";
import { holdPerson } from "../../test/lock-queue";
import { cleanupOrderFixtures } from "../../test/order-fixtures";
import { handlePrismaError } from "../../utils/prisma-error-handler";

import { startLockBudget } from "./lock-budget";

const BUDGET_MS = 700;

const oneConnection = new URL(baseEnv.DATABASE_URL);

oneConnection.searchParams.set("connection_limit", "1");

const client = new PrismaClient({ datasourceUrl: oneConnection.toString() });

const ids = createBillingFixtureIds();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "performance", "hrtime"] });
});

afterEach(async () => {
  vi.useRealTimers();
  await client.$executeRaw`RESET statement_timeout`;
  await cleanupOrderFixtures(ids);
});

afterAll(async () => {
  await client.$disconnect();
});

const readStatementLimit = async (
  from: Pick<TxClient, "$queryRaw">,
): Promise<string | undefined> => {
  const [row] = await from.$queryRaw<{ timeout: string }[]>`
    SELECT current_setting('statement_timeout') AS timeout
  `;

  return row?.timeout;
};

const sleep = (tx: Pick<TxClient, "$executeRaw">, ms: number): Promise<number> =>
  tx.$executeRaw`SELECT pg_sleep(${ms / 1_000})`;

describe("the limit of a statement under a budget", () => {
  it("is its share of what is left and its share of the allowance", async () => {
    const seen = await client.$transaction(async (tx) => {
      const { limitNextWait } = startLockBudget(tx, BUDGET_MS);

      await limitNextWait();

      const whole = await readStatementLimit(tx);

      vi.advanceTimersByTime(100);
      await limitNextWait(4);

      return [whole, await readStatementLimit(tx)];
    });

    expect(seen).toEqual(["800ms", "175ms"]);
  });

  it("leaves a statement its allowance when the budget is spent, and no more", async () => {
    await client.$transaction(async (tx) => {
      const { limitNextWait } = startLockBudget(tx, BUDGET_MS);

      vi.advanceTimersByTime(BUDGET_MS * 10);
      await limitNextWait();

      expect(await readStatementLimit(tx)).toBe("101ms");
      await expect(sleep(tx, 40)).resolves.toBeDefined();
    });

    await expect(
      client.$transaction(async (tx) => {
        const { limitNextWait } = startLockBudget(tx, BUDGET_MS);

        vi.advanceTimersByTime(BUDGET_MS);
        await limitNextWait();
        await sleep(tx, 1_000);
      }),
    ).rejects.toMatchObject({ code: "P2010", meta: { code: "57014" } });
  });

  it("gives way to the limit of before behind the last wait, however many waits there were", async () => {
    await client.$executeRaw`SET statement_timeout = '25s'`;

    const seen = await client.$transaction(async (tx) => {
      const { limitNextWait, liftStatementLimit } = startLockBudget(tx, BUDGET_MS);

      await limitNextWait();
      await limitNextWait(2);
      await liftStatementLimit();

      const lifted = await readStatementLimit(tx);

      await limitNextWait();

      const limitedAgain = await readStatementLimit(tx);

      await liftStatementLimit();

      return [lifted, limitedAgain, await readStatementLimit(tx)];
    });

    expect(seen).toEqual(["25s", "800ms", "25s"]);
  });

  it("does not remember the limit of an earlier transaction of the connection", async () => {
    const limitOnce = (): Promise<string | undefined> =>
      client.$transaction(async (tx) => {
        const { limitNextWait, liftStatementLimit } = startLockBudget(tx, BUDGET_MS);

        await limitNextWait();
        await liftStatementLimit();

        return readStatementLimit(tx);
      });

    await client.$executeRaw`SET statement_timeout = '25s'`;
    expect(await limitOnce()).toBe("25s");
    await client.$executeRaw`SET statement_timeout = '20s'`;
    expect(await limitOnce()).toBe("20s");
    expect(await readStatementLimit(client)).toBe("20s");
  });
});

const cutRawStatement = (): Promise<unknown> =>
  client.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL statement_timeout = 20`;
    await sleep(tx, 1_000);
  });

const cutModelStatement = async (): Promise<unknown> => {
  const { id } = await createAdminOf(ids);
  const held = await holdPerson(id);

  try {
    return await client.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = 20`;
      await tx.user.update({ where: { id }, data: { timezone: "UTC" } });
    });
  } finally {
    await held.commit();
  }
};

describe("a statement that ran into the limit of a statement", () => {
  it.each([
    ["written by hand", cutRawStatement],
    ["of a model", cutModelStatement],
  ])("is 503 where a budget stands and 500 as before elsewhere: %s", async (_name, cut) => {
    const refusalOf = (hasStatementBudget: boolean): Promise<unknown> =>
      cut().catch((error: unknown) =>
        handlePrismaError(error, { entity: "User", hasStatementBudget }),
      );

    await expect(refusalOf(true)).rejects.toMatchObject({
      statusCode: 503,
      message: "User operation timed out, please retry",
    });
    await expect(refusalOf(false)).rejects.toMatchObject({ statusCode: 500 });
  });
});
