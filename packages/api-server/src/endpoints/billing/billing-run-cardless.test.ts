import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { failReadsOf, FAULTS } from "../../test/billing-fault-fixtures";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  createNeighbour,
  listRenewals,
  payCharges,
  readRow,
  runHourly,
  runOf,
  withoutPause,
} from "../../test/billing-run-fixtures";
import { createAppliedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const DUE_ROWS = 2;
const HALF_AN_HOUR = 30 * MS_PER_MINUTE;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createCardlessRow = async (stand: PurchaseStand) => {
  const periodEnd = after(PURCHASE_NOW, -MS_PER_HOUR);
  const periodStart = after(periodEnd, -28 * MS_PER_DAY);

  return createAppliedPurchase(stand, {
    period: { paidAt: periodStart, periodStart, periodEnd },
    subscription: { autoRenew: true, cardToken: null },
    purchase: { autoRenew: true, deliveredAt: periodStart },
  });
};

describe("a due row without a card whose purchase Monobank does not show", () => {
  it.each(FAULTS)(
    "ends the charges of one run and lets the others go first in the next one: $fault",
    async ({ stoppedBy, toError }) => {
      const stand = await createPurchaseStand(ids);
      const { invoice } = await createCardlessRow(stand);
      const before = await readRow(stand);
      const others: PurchaseStand[] = [];

      for (let place = 0; place < DUE_ROWS; place++) {
        others.push(await createNeighbour(ids, stand));
      }

      payCharges(stand);
      failReadsOf(stand, invoice, await toError());

      expect((await runOf(stand)).charges).toMatchObject({ paid: 0, stoppedBy });
      expect(countCharges(stand)).toBe(0);

      const row = await readRow(stand);

      expect(withoutPause(row)).toEqual(withoutPause(before));
      expect(row.nextChargeAt).toEqual(after(stand.clock.now(), HALF_AN_HOUR));

      const [next] = await runHourly(stand, 1);

      expect(next?.charges).toMatchObject({ paid: DUE_ROWS });

      for (const other of others) {
        expect(await listRenewals(other)).toMatchObject([{ stage: "PAID" }]);
      }

      expect(await listRenewals(stand)).toEqual([]);
      expect(withoutPause(await readRow(stand))).toEqual(withoutPause(before));
    },
  );
});
