import { cleanupRaw } from "./helpers";

const SAFE_VALUE = /^[\w:-]+$/;

export type RefusedErrorCode = "raise_exception" | "unique_violation";

type RefusedTable = {
  table:
    | "app_subscriptions"
    | "app_transactions"
    | "app_purchases"
    | "lms_training_plans"
    | "lms_plan_enrollments"
    | "app_coach_athlete_assignments"
    | "app_billing_emails";
  column: string;
  value: string;
  errorCode?: RefusedErrorCode | undefined;
};

export type RefusedWrites = {
  countRefused: () => Promise<number>;
  allow: () => Promise<void>;
};

export const refuseWrites = async ({
  table,
  column,
  value,
  errorCode = "raise_exception",
}: RefusedTable): Promise<RefusedWrites> => {
  if (!SAFE_VALUE.test(value) || !SAFE_VALUE.test(column)) {
    throw new Error("a refused write is told by a plain column and a plain value");
  }

  const name = `test_refusal_${crypto.randomUUID().replaceAll("-", "")}`;

  await cleanupRaw.$executeRawUnsafe(`CREATE SEQUENCE "${name}_seq" MINVALUE 0 START 0`);
  await cleanupRaw.$executeRawUnsafe(`SELECT nextval('"${name}_seq"')::int`);
  await cleanupRaw.$executeRawUnsafe(
    `CREATE FUNCTION "${name}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM nextval('"${name}_seq"'); RAISE EXCEPTION 'synthetic write failure' USING ERRCODE = '${errorCode}'; END $$`,
  );
  await cleanupRaw.$executeRawUnsafe(
    `CREATE TRIGGER "${name}" BEFORE INSERT OR UPDATE ON "${table}" FOR EACH ROW WHEN (NEW."${column}" = '${value}') EXECUTE FUNCTION "${name}"()`,
  );

  return {
    countRefused: async () => {
      const [sequence] = await cleanupRaw.$queryRawUnsafe<{ refused: number }[]>(
        `SELECT last_value::int AS refused FROM "${name}_seq"`,
      );

      return sequence?.refused ?? 0;
    },
    allow: async () => {
      await cleanupRaw.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${name}" CASCADE`);
      await cleanupRaw.$executeRawUnsafe(`DROP SEQUENCE IF EXISTS "${name}_seq"`);
    },
  };
};
