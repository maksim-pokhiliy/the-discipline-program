import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { failReadsOf, FAULTS, linesNaming } from "../../test/billing-fault-fixtures";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { createNeighbour, readRow, runHourly, runOf } from "../../test/billing-run-fixtures";
import { refundInvoice } from "../../test/fake-payment";
import { type AppliedPurchase, createAppliedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const OLDER_THAN_A_DAY = MS_PER_DAY + MS_PER_MINUTE;
const YOUNGER_THAN_A_DAY = MS_PER_DAY - MS_PER_MINUTE;
const LAST_CHECK_MS = 23 * MS_PER_HOUR + 30 * MS_PER_MINUTE;
const HOURS_OF_ONE_ERROR = 22;
const HOURS_TO_THREE_DAYS = 50;
const MOST_ERRORS_OF_THREE_DAYS = 4;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type Paid = AppliedPurchase & { stand: PurchaseStand };

const createPaid = async (
  stand: PurchaseStand,
  ageMs: number,
  checkedAt: Date | null = null,
): Promise<Paid> => {
  const reader = await createPurchaseStand(ids);
  const own = { ...stand, buyer: reader.buyer, onSale: reader.onSale };
  const paidAt = after(PURCHASE_NOW, -ageMs);
  const paid = await createAppliedPurchase(own, {
    period: { paidAt, periodStart: paidAt, periodEnd: after(paidAt, 28 * MS_PER_DAY) },
    purchase: { deliveredAt: paidAt, checkedAt },
  });

  return { ...paid, stand: own };
};

const refsOf = (paid: Paid[]): string[] => paid.map(({ invoice }) => invoice.providerRef);

const readRefs = ({ payment }: PurchaseStand): string[] =>
  payment.calls.map(({ subject }) => subject);

describe("the refund check of a payment older than a day that Monobank never answers", () => {
  it.each(FAULTS)("does not end the checks after $fault", async ({ toError }) => {
    const stand = await createPurchaseStand(ids);
    const failing = await createPaid(stand, OLDER_THAN_A_DAY);
    const refunded = await createPaid(
      stand,
      OLDER_THAN_A_DAY + MS_PER_DAY,
      after(PURCHASE_NOW, -MS_PER_DAY),
    );
    const before = await readRow(failing.stand);

    refundInvoice(refunded.invoice, PURCHASE_NOW);
    failReadsOf(stand, failing.invoice, await toError());

    const { refundChecks } = await runOf(stand);

    expect(await readRow(refunded.stand)).toMatchObject({ status: "EXPIRED" });
    expect(refundChecks).toMatchObject({ stoppedBy: null });
    expect(readRefs(stand)).toEqual(refsOf([failing, refunded]));
    expect(await readRow(failing.stand)).toEqual(before);
  });

  it.each(FAULTS)("is an error once a day that names it after $fault", async ({ toError }) => {
    const stand = await createPurchaseStand(ids);
    const { purchase, invoice } = await createPaid(stand, OLDER_THAN_A_DAY);
    const error = await toError();

    failReadsOf(stand, invoice, error);
    await runOf(stand);

    const told = linesNaming(observers, "error", purchase.id);

    expect(told).toHaveLength(1);
    expect(told[0]).toContain(error.code);

    await runHourly(stand, HOURS_OF_ONE_ERROR);
    expect(linesNaming(observers, "error", purchase.id)).toHaveLength(1);

    await runHourly(stand, HOURS_TO_THREE_DAYS);

    const { length } = linesNaming(observers, "error", purchase.id);

    expect(length).toBeGreaterThan(1);
    expect(length).toBeLessThanOrEqual(MOST_ERRORS_OF_THREE_DAYS);
  });

  it("comes behind the checks of younger payments", async () => {
    const stand = await createPurchaseStand(ids);
    const older = await createPaid(stand, OLDER_THAN_A_DAY);
    const younger = await createPaid(
      stand,
      YOUNGER_THAN_A_DAY,
      after(PURCHASE_NOW, -LAST_CHECK_MS),
    );

    await runOf(stand);

    expect(readRefs(stand)).toEqual(refsOf([younger, older]));
  });
});

describe("the refund check of a payment younger than a day that Monobank does not answer", () => {
  it.each(FAULTS)(
    "ends the checks and is a warning that names it after $fault",
    async ({ stoppedBy, toError }) => {
      const stand = await createPurchaseStand(ids);
      const failing = await createPaid(stand, YOUNGER_THAN_A_DAY);
      const error = await toError();

      await createNeighbour(ids, stand, { form: "running" });
      failReadsOf(stand, failing.invoice, error);

      expect((await runOf(stand)).refundChecks).toMatchObject({ stoppedBy });
      expect(readRefs(stand)).toEqual(refsOf([failing]));

      const warnings = linesNaming(observers, "warn", failing.purchase.id);

      expect(warnings).not.toEqual([]);
      expect(warnings.join()).toContain(error.code);
      expect(linesNaming(observers, "error", failing.purchase.id)).toEqual([]);
    },
  );
});
