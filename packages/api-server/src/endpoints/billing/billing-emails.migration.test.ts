import { readFileSync } from "node:fs";

import { type Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import { createAppliedPurchase } from "../../test/payment-fixtures";
import { createPurchaseStand, PURCHASE_NOW } from "../../test/purchase-stand";
import { createTestPurchase } from "../../test/storefront-fixtures";

const SQL = readFileSync(
  new URL(
    "../../../prisma/migrations/20261229181203_storefront_billing_emails/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
const STATEMENTS = SQL.split(/^-- .*$/m)
  .map((statement) => statement.trim())
  .filter(Boolean);
const TX_TIMEOUT_MS = 20_000;
const REHEARSAL = "emails_rehearsal";
const NEW_TABLE = "app_billing_emails";
const OLD_TABLES = ["app_purchases", "app_subscriptions"];
const KINDS = ["NEW", "EXTENSION", "PAY_NOW", "RENEWAL"] as const;

const TAKE_THE_CHANGE_BACK = [
  `CREATE SCHEMA ${REHEARSAL}`,
  ...OLD_TABLES.flatMap((table) => [
    `CREATE TABLE ${REHEARSAL}."${table}" (LIKE public."${table}" INCLUDING ALL)`,
    `INSERT INTO ${REHEARSAL}."${table}" SELECT * FROM public."${table}"`,
  ]),
  `SET LOCAL search_path = ${REHEARSAL}, public`,
  `ALTER TABLE "app_purchases" DROP COLUMN "startedBy"`,
];

type Column = { column: string; type: string; isNullable: string; default: string | null };
type Row = { table: string; row: Prisma.JsonObject };
type Observed = { columns: Column[]; publicEnums: string[]; rows: Row[] };

const observe = async (tx: Prisma.TransactionClient): Promise<Observed> => ({
  columns: await tx.$queryRaw<Column[]>`
    SELECT table_name || '.' || column_name AS "column", data_type AS "type",
      is_nullable AS "isNullable", column_default AS "default"
    FROM information_schema.columns WHERE table_schema = ${REHEARSAL} ORDER BY 1
  `,
  publicEnums: (
    await tx.$queryRaw<{ label: string }[]>`
      SELECT typname || '.' || enumlabel AS label FROM pg_enum
      JOIN pg_type ON pg_type.oid = enumtypid JOIN pg_namespace ON pg_namespace.oid = typnamespace
      WHERE nspname = 'public' ORDER BY typname, enumsortorder
    `
  ).map(({ label }) => label),
  rows: await tx.$queryRaw<Row[]>`
    SELECT 'app_purchases' AS "table", to_jsonb(p) AS "row" FROM "app_purchases" p
    UNION ALL SELECT 'app_subscriptions', to_jsonb(s) FROM "app_subscriptions" s
    ORDER BY 1, 2
  `,
});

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
  const stand = await createPurchaseStand(ids);

  await createAppliedPurchase(stand);

  for (const kind of KINDS) {
    await createTestPurchase(stand.buyer.id, stand.onSale, PURCHASE_NOW, { kind });
  }

  ({ before, after } = await rehearse());
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const ofOldTables = ({ columns }: Observed): Column[] =>
  columns.filter(({ column }) => !column.startsWith(`${NEW_TABLE}.`));

describe("migration 20261229181203_storefront_billing_emails", () => {
  it("keeps every old row as it was, with nobody named as the starter of an old charge", () => {
    expect(new Set(before.rows.map(({ table }) => table))).toEqual(new Set(OLD_TABLES));
    expect(new Set(before.rows.flatMap(({ row }) => row.kind ?? []))).toEqual(new Set(KINDS));
    expect(
      after.rows.map(({ table, row: { startedBy: _startedBy, ...row } }) => ({ table, row })),
    ).toEqual(before.rows);
    expect(
      after.rows.filter(({ table }) => table === "app_purchases").map(({ row }) => row.startedBy),
    ).toEqual(before.rows.flatMap(({ table }) => (table === "app_purchases" ? [null] : [])));
  });

  it("adds one nullable column to the old tables and changes nothing else in them", () => {
    const known = new Set(before.columns.map(({ column }) => column));

    expect(ofOldTables(after).filter(({ column }) => known.has(column))).toEqual(before.columns);
    expect(ofOldTables(after).filter(({ column }) => !known.has(column))).toEqual([
      {
        column: "app_purchases.startedBy",
        type: "USER-DEFINED",
        isNullable: "YES",
        default: null,
      },
    ]);
  });

  it("adds no value to an enum there was", () => {
    expect(before.publicEnums).not.toEqual([]);
    expect(after.publicEnums).toEqual(before.publicEnums);
  });

  it("waits at most five seconds for a lock", () => {
    expect(STATEMENTS[0]).toBe("SET LOCAL lock_timeout = '5s';");
  });
});
