import { readFileSync } from "node:fs";

import { type Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createBillingFixtureIds, createTrackedWebhookEvent } from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import { cleanupOrderFixtures, createInvitingCoach, createLink } from "../../test/order-fixtures";
import { createOwedEmail } from "../../test/owed-email-fixtures";
import { createAppliedPurchase } from "../../test/payment-fixtures";
import { createPurchaseStand, PURCHASE_NOW } from "../../test/purchase-stand";

const SQL = readFileSync(
  new URL(
    "../../../prisma/migrations/20261231040827_storefront_billing_orders/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
const STATEMENTS = SQL.split(/^-- .*$/m)
  .map((statement) => statement.trim())
  .filter(Boolean);
const TX_TIMEOUT_MS = 20_000;
const REHEARSAL = "orders_rehearsal";
const NEW_TABLE = "app_purchase_orders";
const OLD_TABLES = [
  "app_billing_emails",
  "app_billing_webhook_events",
  "app_purchases",
  "app_user_invite_tokens",
  "users",
];
const FORBIDDEN =
  /\bDROP\s+(TABLE|COLUMN|TYPE)\b|\bRENAME\b|\bBEGIN\b|\bCOMMIT\b|\bCONCURRENTLY\b/i;

const TAKE_THE_CHANGE_BACK = [
  `CREATE SCHEMA ${REHEARSAL}`,
  ...OLD_TABLES.flatMap((table) => [
    `CREATE TABLE ${REHEARSAL}."${table}" (LIKE public."${table}" INCLUDING ALL)`,
    `INSERT INTO ${REHEARSAL}."${table}" SELECT * FROM public."${table}"`,
  ]),
  `SET LOCAL search_path = ${REHEARSAL}, public`,
  `ALTER TABLE "app_billing_webhook_events" DROP COLUMN "orderId"`,
  `ALTER TABLE "app_user_invite_tokens" ALTER COLUMN "createdByAdminId" SET NOT NULL`,
];

type Column = { column: string; type: string; isNullable: string; default: string | null };
type Row = { table: string; row: Prisma.JsonObject };
type Observed = { columns: Column[]; publicEnums: string[]; rows: Row[] };

const readRows = async (tx: Prisma.TransactionClient): Promise<Row[]> => {
  const rows: Row[] = [];

  for (const table of OLD_TABLES) {
    const ofTable = await tx.$queryRawUnsafe<Pick<Row, "row">[]>(
      `SELECT to_jsonb(t) AS "row" FROM "${table}" t ORDER BY id`,
    );

    rows.push(...ofTable.map(({ row }) => ({ table, row })));
  }

  return rows;
};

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
  rows: await readRows(tx),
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
  const { purchase } = await createAppliedPurchase(stand);
  const coach = await createInvitingCoach(ids);

  await createTrackedWebhookEvent(ids, { purchaseId: purchase.id });
  await createTrackedWebhookEvent(ids);
  await createLink(stand.buyer.id, { createdAt: PURCHASE_NOW, createdByAdminId: coach.id });
  await createOwedEmail(ids, "ACTIVE");

  ({ before, after } = await rehearse());
});

afterAll(async () => {
  await cleanupOrderFixtures(ids);
});

const ofOldTables = ({ columns }: Observed): Column[] =>
  columns.filter(({ column }) => !column.startsWith(`${NEW_TABLE}.`));

describe("migration 20261231040827_storefront_billing_orders", () => {
  it("keeps every old row as it was, and no old message names an order", () => {
    const orderIds = after.rows.flatMap(({ table, row }) =>
      table === "app_billing_webhook_events" ? [row.orderId] : [],
    );

    expect(new Set(before.rows.map(({ table }) => table))).toEqual(new Set(OLD_TABLES));
    expect(
      after.rows.map(({ table, row: { orderId: _orderId, ...row } }) => ({ table, row })),
    ).toEqual(before.rows);
    expect(orderIds.length).toBeGreaterThanOrEqual(2);
    expect(new Set(orderIds)).toEqual(new Set([null]));
  });

  it("adds one nullable column to the old tables and lets the issuer of a link be empty, nothing else", () => {
    const issuer = "app_user_invite_tokens.createdByAdminId";
    const known = new Set(before.columns.map(({ column }) => column));

    expect(ofOldTables(after).filter(({ column }) => known.has(column))).toEqual(
      before.columns.map((column) =>
        column.column === issuer ? { ...column, isNullable: "YES" } : column,
      ),
    );
    expect(ofOldTables(after).filter(({ column }) => !known.has(column))).toEqual([
      {
        column: "app_billing_webhook_events.orderId",
        type: "text",
        isNullable: "YES",
        default: null,
      },
    ]);
    expect(before.columns.find(({ column }) => column === issuer)).toMatchObject({
      isNullable: "NO",
    });
  });

  it("adds no value to an enum there was", () => {
    expect(before.publicEnums).not.toEqual([]);
    expect(after.publicEnums).toEqual(before.publicEnums);
  });

  it("waits at most five seconds for a lock, takes nothing away and controls no transaction", () => {
    expect(STATEMENTS[0]).toBe("SET LOCAL lock_timeout = '5s';");
    expect(SQL).not.toMatch(FORBIDDEN);
  });
});
