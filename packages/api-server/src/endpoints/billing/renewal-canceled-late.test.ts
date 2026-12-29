import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { listRenewalPayments, readRow } from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { storedCardOf } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import { after, createInvoicedRenewal, createSubscriber } from "../../test/renewal-fixtures";
import { SETTLEMENT_DOORS } from "../../test/settlement-doors";
import { readPurchase } from "../../test/storefront-fixtures";

const PAID_AT = after(PURCHASE_NOW, -MS_PER_HOUR);
const CANCELED_AT = after(PURCHASE_NOW, -2 * MS_PER_HOUR);

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const ROWS = [
  {
    when: "in its period",
    endsAt: after(PURCHASE_NOW, 7 * MS_PER_DAY),
    periodStart: after(PURCHASE_NOW, 7 * MS_PER_DAY),
    periodEnd: new Date("2027-04-14T11:00:00.000Z"),
  },
  {
    when: "after its period",
    endsAt: after(PURCHASE_NOW, -90 * 60_000),
    periodStart: PAID_AT,
    periodEnd: new Date("2027-04-07T10:00:00.000Z"),
  },
];

const CASES = ROWS.flatMap((row) =>
  SETTLEMENT_DOORS.map(([door, settle]) => ({ ...row, door, settle })),
);

describe("a charge of a cancelled row that is found paid", () => {
  it.each(CASES)(
    "adds its period and leaves the row cancelled: $when, $door",
    async ({ endsAt, periodStart, periodEnd, settle }) => {
      const { stand } = await createSubscriber(ids, {
        form: "cancelled",
        endsAt,
        subscription: { canceledAt: CANCELED_AT },
      });
      const charge = await createInvoicedRenewal(stand, {
        stage: "UNCONFIRMED",
        failureCode: "NO_ANSWER",
        ageMs: 2 * MS_PER_DAY,
      });

      payInvoice(charge.invoice, PAID_AT, storedCardOf(stand.buyer.id));
      await settle(stand, charge);

      expect(await listRenewalPayments(stand)).toMatchObject([{ periodStart, periodEnd }]);
      expect(await readPurchase(charge.purchase.id)).toMatchObject({ stage: "PAID" });
      expect(await readRow(stand)).toMatchObject({
        status: "CANCELED",
        canceledAt: CANCELED_AT,
        currentPeriodEnd: periodEnd,
        cardToken: null,
        endedAt: null,
      });
    },
  );
});
