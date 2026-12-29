import { type PrismaClient } from "@prisma/client";
import { afterEach, describe, expect, it } from "vitest";

import { clearAll } from "../../../prisma/seed/clear-all";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import { createOwedEmail, listEmailsOf } from "../../test/owed-email-fixtures";
import { findTablesGrownSince, takeTableCensus } from "../../test/table-census";

const TABLE = "app_billing_emails";
const WIPE_TIMEOUT_MS = 20_000;
const ROLLBACK = new Error("roll the wipe back");

const ids = createBillingFixtureIds();

afterEach(async () => {
  await cleanupBillingFixtures(ids);
});

describe("the table of owed emails", () => {
  it("refuses a second row with the key of the first", async () => {
    const { email, buyer } = await createOwedEmail(ids, "ACTIVE");

    await expect(
      createOwedEmail(ids, "RENEWED", { email: { eventKey: email.eventKey } }),
    ).rejects.toMatchObject({ code: "P2002" });
    expect(await listEmailsOf(buyer.id)).toHaveLength(1);
  });

  it("loses the emails of a subscription that is deleted, and no others", async () => {
    const gone = await createOwedEmail(ids, "CLOSED");
    const kept = await createOwedEmail(ids, "ACTIVE");

    await cleanupRaw.subscription.delete({ where: { id: gone.subscription.id } });

    expect(
      await cleanupRaw.billingEmail.findMany({
        where: { id: { in: [gone.email.id, kept.email.id] } },
      }),
    ).toEqual([kept.email]);
  });

  it("is left as it was by the cleanup of the tests", async () => {
    const before = await takeTableCensus();

    await createOwedEmail(ids, "ACTIVE");
    expect((await takeTableCensus()).get(TABLE)).toBe((before.get(TABLE) ?? 0) + 1);

    await cleanupBillingFixtures(ids);
    expect(await findTablesGrownSince(before)).toEqual([]);
  });

  it("is emptied by clearAll", async () => {
    const counts: (number | undefined)[] = [];

    await createOwedEmail(ids, "ACTIVE");
    await expect(
      cleanupRaw.$transaction(
        async (tx) => {
          counts.push((await takeTableCensus(tx)).get(TABLE));
          await clearAll(tx as PrismaClient);
          counts.push((await takeTableCensus(tx)).get(TABLE));

          throw ROLLBACK;
        },
        { timeout: WIPE_TIMEOUT_MS },
      ),
    ).rejects.toBe(ROLLBACK);

    expect(counts).toEqual([1, 0]);
  });
});
