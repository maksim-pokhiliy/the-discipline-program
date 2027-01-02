import { readFileSync } from "node:fs";

import { type Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import { createOwedEmail } from "../../test/owed-email-fixtures";

const SQL = readFileSync(
  new URL(
    "../../../prisma/migrations/20261231144152_storefront_billing_buyer_language/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
const STATEMENTS = SQL.split(/^-- .*$/m)
  .map((statement) => statement.trim())
  .filter(Boolean);
const TX_TIMEOUT_MS = 20_000;
const REHEARSAL = "buyer_language_rehearsal";
const KINDS_BEFORE = [
  "ACTIVE",
  "RENEWED",
  "CHARGE_FAILED",
  "LAST_DAY",
  "CLOSED",
  "CANCELED",
  "ENDS_SOON",
  "PROGRAM_CLOSED",
];
const NEW_COLUMNS = {
  app_billing_emails: { locale: null },
  users: { locale: null, isNameFromPurchase: false },
};

const TAKE_THE_CHANGE_BACK = [
  `CREATE SCHEMA ${REHEARSAL}`,
  ...Object.keys(NEW_COLUMNS).flatMap((table) => [
    `CREATE TABLE ${REHEARSAL}."${table}" (LIKE public."${table}" INCLUDING ALL)`,
    `INSERT INTO ${REHEARSAL}."${table}" SELECT * FROM public."${table}"`,
  ]),
  `SET LOCAL search_path = ${REHEARSAL}, public`,
  `CREATE TYPE ${REHEARSAL}."BillingEmailKind" AS ENUM (${KINDS_BEFORE.map((kind) => `'${kind}'`).join(", ")})`,
  `ALTER TABLE "app_billing_emails" DROP COLUMN "locale",
    ALTER COLUMN "kind" TYPE ${REHEARSAL}."BillingEmailKind"
    USING "kind"::text::${REHEARSAL}."BillingEmailKind"`,
  `ALTER TABLE "users" DROP COLUMN "locale", DROP COLUMN "isNameFromPurchase"`,
];

type Column = { column: string; type: string; isNullable: string; default: string | null };
type Row = { table: string; row: Prisma.JsonObject };
type Observed = { columns: Column[]; indexes: string[]; kinds: string[]; rows: Row[] };

const observe = async (tx: Prisma.TransactionClient): Promise<Observed> => {
  const indexes = await tx.$queryRaw<{ indexdef: string }[]>`
    SELECT indexdef FROM pg_indexes WHERE schemaname = ${REHEARSAL} ORDER BY indexdef
  `;
  const kinds = await tx.$queryRaw<{ label: string }[]>`
    SELECT enumlabel::text AS label FROM pg_enum JOIN pg_type ON pg_type.oid = enumtypid
    JOIN pg_namespace ON pg_namespace.oid = typnamespace
    WHERE typname = 'BillingEmailKind' AND nspname = ${REHEARSAL} ORDER BY enumsortorder
  `;

  return {
    columns: await tx.$queryRaw<Column[]>`
      SELECT table_name || '.' || column_name AS "column", data_type AS "type",
        is_nullable AS "isNullable", column_default AS "default"
      FROM information_schema.columns WHERE table_schema = ${REHEARSAL} ORDER BY 1
    `,
    indexes: indexes.map(({ indexdef }) => indexdef),
    kinds: kinds.map(({ label }) => label),
    rows: await tx.$queryRaw<Row[]>`
      SELECT 'app_billing_emails' AS "table", to_jsonb(e) AS "row" FROM "app_billing_emails" e
      UNION ALL SELECT 'users', to_jsonb(u) FROM "users" u
      ORDER BY 1, 2
    `,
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
  await createOwedEmail(ids, "ACTIVE");
  await createOwedEmail(ids, "CLOSED");
  ({ before, after } = await rehearse());
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

describe("migration 20261231144152_storefront_billing_buyer_language", () => {
  it("keeps every old account and owed letter, which name no language and no name of a purchase", () => {
    const sorted = (rows: Row[]) => rows.map((row) => JSON.stringify(row)).sort();
    const added: Record<string, Prisma.JsonObject> = NEW_COLUMNS;
    const inKeyOrder = ({ table, row }: Row): Row => ({
      table,
      row: Object.fromEntries(Object.entries(row).sort(([a], [b]) => (a < b ? -1 : 1))),
    });

    expect(before.rows.filter(({ table }) => table === "app_billing_emails")).toHaveLength(2);
    expect(before.rows.filter(({ table }) => table === "users").length).toBeGreaterThanOrEqual(2);
    expect(sorted(after.rows.map(inKeyOrder))).toEqual(
      sorted(
        before.rows.map(({ table, row }) =>
          inKeyOrder({ table, row: { ...row, ...added[table] } }),
        ),
      ),
    );
  });

  it("adds the two languages and the mark of the name, and no index", () => {
    const known = new Set(before.columns.map(({ column }) => column));

    expect(after.columns.filter(({ column }) => !known.has(column))).toEqual([
      { column: "app_billing_emails.locale", type: "text", isNullable: "YES", default: null },
      { column: "users.isNameFromPurchase", type: "boolean", isNullable: "NO", default: "false" },
      { column: "users.locale", type: "text", isNullable: "YES", default: null },
    ]);
    expect(after.columns.filter(({ column }) => known.has(column))).toEqual(before.columns);
    expect(after.indexes).toEqual(before.indexes);
  });

  it("adds the kind NO_PASSWORD and uses it nowhere", () => {
    expect(before.kinds).toEqual(KINDS_BEFORE);
    expect(after.kinds).toEqual([...KINDS_BEFORE, "NO_PASSWORD"]);
    expect(SQL.match(/NO_PASSWORD/g)).toHaveLength(1);
  });

  it("waits at most five seconds for a lock", () => {
    expect(STATEMENTS[0]).toBe("SET LOCAL lock_timeout = '5s';");
  });
});
