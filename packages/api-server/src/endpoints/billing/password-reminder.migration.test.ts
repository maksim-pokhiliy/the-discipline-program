import { readFileSync } from "node:fs";

import { type Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import { createOwedEmail } from "../../test/owed-email-fixtures";

const SQL = readFileSync(
  new URL(
    "../../../prisma/migrations/20270102120034_storefront_billing_password_reminder/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
const STATEMENTS = SQL.split(/^-- .*$/m)
  .map((statement) => statement.trim())
  .filter(Boolean);
const TX_TIMEOUT_MS = 20_000;
const REHEARSAL = "password_reminder_rehearsal";
const KINDS_BEFORE = [
  "ACTIVE",
  "RENEWED",
  "CHARGE_FAILED",
  "LAST_DAY",
  "CLOSED",
  "CANCELED",
  "ENDS_SOON",
  "PROGRAM_CLOSED",
  "NO_PASSWORD",
] as const;

const TAKE_THE_CHANGE_BACK = [
  `CREATE SCHEMA ${REHEARSAL}`,
  `CREATE TABLE ${REHEARSAL}."app_billing_emails" (LIKE public."app_billing_emails" INCLUDING ALL)`,
  `INSERT INTO ${REHEARSAL}."app_billing_emails" SELECT * FROM public."app_billing_emails"`,
  `SET LOCAL search_path = ${REHEARSAL}, public`,
  `CREATE TYPE ${REHEARSAL}."BillingEmailKind" AS ENUM (${KINDS_BEFORE.map((kind) => `'${kind}'`).join(", ")})`,
  `ALTER TABLE "app_billing_emails"
    ALTER COLUMN "kind" TYPE ${REHEARSAL}."BillingEmailKind"
    USING "kind"::text::${REHEARSAL}."BillingEmailKind"`,
];

type Observed = { kinds: string[]; rows: Prisma.JsonObject[] };

const observe = async (tx: Prisma.TransactionClient): Promise<Observed> => {
  const kinds = await tx.$queryRaw<{ label: string }[]>`
    SELECT enumlabel::text AS label FROM pg_enum JOIN pg_type ON pg_type.oid = enumtypid
    JOIN pg_namespace ON pg_namespace.oid = typnamespace
    WHERE typname = 'BillingEmailKind' AND nspname = ${REHEARSAL} ORDER BY enumsortorder
  `;
  const rows = await tx.$queryRaw<{ row: Prisma.JsonObject }[]>`
    SELECT to_jsonb(e) AS "row" FROM "app_billing_emails" e ORDER BY id
  `;

  return { kinds: kinds.map(({ label }) => label), rows: rows.map(({ row }) => row) };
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
  for (const kind of KINDS_BEFORE) {
    await createOwedEmail(ids, kind);
  }

  ({ before, after } = await rehearse());
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

describe("migration 20270102120034_storefront_billing_password_reminder", () => {
  it("keeps every owed letter of every older kind as it was", () => {
    expect(before.rows.map(({ kind }) => kind).sort()).toEqual([...KINDS_BEFORE].sort());
    expect(after.rows).toEqual(before.rows);
  });

  it("adds the kind PASSWORD_REMINDER as the last one and uses it nowhere", () => {
    expect(before.kinds).toEqual(KINDS_BEFORE);
    expect(after.kinds).toEqual([...KINDS_BEFORE, "PASSWORD_REMINDER"]);
    expect(SQL.match(/PASSWORD_REMINDER/g)).toHaveLength(1);
  });

  it("waits at most five seconds for a lock", () => {
    expect(STATEMENTS[0]).toBe("SET LOCAL lock_timeout = '5s';");
  });
});
