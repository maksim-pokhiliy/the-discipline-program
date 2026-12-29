import { readFileSync } from "node:fs";

import { type Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import { createAppliedPurchase } from "../../test/payment-fixtures";
import { createPurchaseStand } from "../../test/purchase-stand";

const SQL = readFileSync(
  new URL(
    "../../../prisma/migrations/20261228150512_storefront_billing_renewals/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
const STATEMENTS = SQL.split(/^-- .*$/m)
  .map((statement) => statement.trim())
  .filter(Boolean);
const TX_TIMEOUT_MS = 20_000;
const TABLES = ["app_purchases", "app_subscriptions", "app_transactions"];
const REHEARSAL = "renewals_rehearsal";
const KINDS_BEFORE = ["NEW", "EXTENSION", "PAY_NOW"];

const TAKE_THE_CHANGE_BACK = [
  `CREATE SCHEMA ${REHEARSAL}`,
  ...TABLES.flatMap((table) => [
    `CREATE TABLE ${REHEARSAL}."${table}" (LIKE public."${table}" INCLUDING ALL)`,
    `INSERT INTO ${REHEARSAL}."${table}" SELECT * FROM public."${table}"`,
  ]),
  `SET LOCAL search_path = ${REHEARSAL}, public`,
  `CREATE TYPE ${REHEARSAL}."PurchaseKind" AS ENUM (${KINDS_BEFORE.map((kind) => `'${kind}'`).join(", ")})`,
  `ALTER TABLE "app_purchases" DROP COLUMN "checkedAt", DROP COLUMN "failureCode",
    ALTER COLUMN "kind" TYPE ${REHEARSAL}."PurchaseKind"
    USING "kind"::text::${REHEARSAL}."PurchaseKind"`,
  `ALTER TABLE "app_subscriptions" DROP COLUMN "nextChargeAt"`,
];

type Column = { column: string; type: string; isNullable: string; default: string | null };
type Row = { table: string; row: Prisma.JsonObject };

type Observed = {
  columns: Column[];
  indexes: string[];
  kinds: string[];
  rows: Row[];
};

const observe = async (tx: Prisma.TransactionClient): Promise<Observed> => {
  const columns = await tx.$queryRaw<Column[]>`
    SELECT table_name || '.' || column_name AS "column", data_type AS "type",
      is_nullable AS "isNullable", column_default AS "default"
    FROM information_schema.columns WHERE table_schema = ${REHEARSAL} ORDER BY 1
  `;
  const indexes = await tx.$queryRaw<{ indexdef: string }[]>`
    SELECT indexdef FROM pg_indexes WHERE schemaname = ${REHEARSAL} ORDER BY indexdef
  `;
  const kinds = await tx.$queryRaw<{ label: string }[]>`
    SELECT enumlabel::text AS label FROM pg_enum JOIN pg_type ON pg_type.oid = enumtypid
    JOIN pg_namespace ON pg_namespace.oid = typnamespace
    WHERE typname = 'PurchaseKind' AND nspname = ${REHEARSAL} ORDER BY enumsortorder
  `;
  const rows = await tx.$queryRaw<Row[]>`
    SELECT 'app_purchases' AS "table", to_jsonb(p) AS "row" FROM "app_purchases" p
    UNION ALL SELECT 'app_subscriptions', to_jsonb(s) FROM "app_subscriptions" s
    UNION ALL SELECT 'app_transactions', to_jsonb(t) FROM "app_transactions" t
    ORDER BY 1
  `;

  return {
    columns,
    indexes: indexes.map(({ indexdef }) => indexdef),
    kinds: kinds.map(({ label }) => label),
    rows,
  };
};

class RollBack extends Error {}

const rehearse = async (): Promise<{ before: Observed; after: Observed }> => {
  const seen: Observed[] = [];

  await expect(
    cleanupRaw.$transaction(
      async (tx) => {
        for (const statement of TAKE_THE_CHANGE_BACK) {
          await tx.$executeRawUnsafe(statement);
        }

        seen.push(await observe(tx));

        for (const statement of STATEMENTS) {
          await tx.$executeRawUnsafe(statement);
        }

        seen.push(await observe(tx));

        throw new RollBack();
      },
      { timeout: TX_TIMEOUT_MS },
    ),
  ).rejects.toBeInstanceOf(RollBack);

  const [before, after] = seen;

  if (before === undefined || after === undefined) {
    throw new Error("the rehearsal of the migration was not observed");
  }

  return { before, after };
};

const ids = createBillingFixtureIds();

let before: Observed;
let after: Observed;

beforeAll(async () => {
  await createAppliedPurchase(await createPurchaseStand(ids));
  ({ before, after } = await rehearse());
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

describe("migration 20261228150512_storefront_billing_renewals", () => {
  it("keeps every old row as it was and reads null in the new columns", () => {
    const added: Record<string, Prisma.JsonObject> = {
      app_purchases: { checkedAt: null, failureCode: null },
      app_subscriptions: { nextChargeAt: null },
      app_transactions: {},
    };

    expect(before.rows.map(({ table }) => table)).toEqual(TABLES);
    expect(after.rows).toEqual(
      before.rows.map(({ table, row }) => ({ table, row: { ...row, ...added[table] } })),
    );
  });

  it("adds three nullable columns without a default, and no index", () => {
    const known = new Set(before.columns.map(({ column }) => column));

    expect(after.columns.filter(({ column }) => !known.has(column))).toEqual([
      {
        column: "app_purchases.checkedAt",
        type: "timestamp without time zone",
        isNullable: "YES",
        default: null,
      },
      { column: "app_purchases.failureCode", type: "text", isNullable: "YES", default: null },
      {
        column: "app_subscriptions.nextChargeAt",
        type: "timestamp without time zone",
        isNullable: "YES",
        default: null,
      },
    ]);
    expect(after.columns.filter(({ column }) => known.has(column))).toEqual(before.columns);
    expect(after.indexes).toEqual(before.indexes);
  });

  it("adds the kind RENEWAL and uses it nowhere", () => {
    expect(before.kinds).toEqual(KINDS_BEFORE);
    expect(after.kinds).toEqual([...KINDS_BEFORE, "RENEWAL"]);
    expect(SQL.match(/RENEWAL/g)).toHaveLength(1);
  });

  it("waits at most five seconds for a lock", () => {
    expect(STATEMENTS[0]).toBe("SET LOCAL lock_timeout = '5s';");
  });
});
