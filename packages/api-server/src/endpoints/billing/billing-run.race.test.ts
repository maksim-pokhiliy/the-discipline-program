import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  createNeighbour,
  createUnansweredCharge,
  createUntakenCharge,
  listRenewalPayments,
  listRenewals,
  payCharges,
  readRow,
  runOf,
} from "../../test/billing-run-fixtures";
import { createGate } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import { MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import {
  CHARGE_LIFE_MS,
  createSubscriber,
  NEXT_PERIOD_END,
  PERIOD_END,
} from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";

const DUE_ROWS = 4;
const ENDED_ROWS = 3;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createNeighbours = async (
  stand: PurchaseStand,
  count: number,
  isRenewing: boolean,
): Promise<PurchaseStand[]> => {
  const rows: PurchaseStand[] = [];

  for (let place = 0; place < count; place++) {
    rows.push(
      await createNeighbour(
        ids,
        stand,
        isRenewing ? {} : { subscription: { autoRenew: false, cardToken: null } },
      ),
    );
  }

  return rows;
};

const expectChargedOnce = async (stand: PurchaseStand): Promise<void> => {
  expect(await listRenewals(stand)).toMatchObject([{ stage: "PAID" }]);
  expect(await listRenewalPayments(stand)).toHaveLength(1);
  expect(await readRow(stand)).toMatchObject({
    status: "ACTIVE",
    currentPeriodStart: PERIOD_END,
    currentPeriodEnd: NEXT_PERIOD_END,
    nextChargeAt: null,
  });
};

describe("two runs at once", () => {
  it("charge a row once when the second runs while the first is at Monobank", async () => {
    const { stand } = await createSubscriber(ids);
    const gate = createGate();

    stand.payment.hooks.onCharge = async (invoice) => {
      await gate.pass();
      payInvoice(invoice, stand.clock.now());
    };

    const first = runOf(stand);

    await Promise.race([gate.reached, first]);

    try {
      expect((await runOf(stand)).charges).toMatchObject({ paid: 0 });
      expect(countCharges(stand)).toBe(1);
    } finally {
      gate.open();
    }

    expect((await first).charges).toMatchObject({ paid: 1 });
    await expectChargedOnce(stand);
  });

  it("charge every due row once and write every end once", async () => {
    const { stand } = await createSubscriber(ids);
    const due = [stand, ...(await createNeighbours(stand, DUE_ROWS - 1, true))];
    const over = await createNeighbours(stand, ENDED_ROWS, false);

    payCharges(stand);

    const reports = await Promise.all([runOf(stand), runOf(stand), runOf(stand)]);

    expect(countCharges(stand)).toBe(DUE_ROWS);
    expect(reports.reduce((total, { ended }) => total + ended, 0)).toBe(ENDED_ROWS);
    expect(reports.reduce((total, { charges }) => total + charges.paid, 0)).toBe(DUE_ROWS);

    for (const row of due) {
      await expectChargedOnce(row);
    }

    for (const row of over) {
      expect(await readRow(row)).toMatchObject({ status: "EXPIRED", endedAt: PERIOD_END });
    }
  });

  it("apply once the payment that both of them find", async () => {
    const { stand, invoice } = await createUnansweredCharge(ids, { ageMs: MS_PER_HOUR });

    payInvoice(invoice, PERIOD_END);
    await Promise.all([runOf(stand), runOf(stand)]);

    await expectChargedOnce(stand);
    expect(countCharges(stand)).toBe(0);
  });
});

describe("a question that becomes a person's in two runs at once", () => {
  it("is told of once", async () => {
    const { stand, purchase } = await createUntakenCharge(ids, { ageMs: CHARGE_LIFE_MS });

    stand.payment.hooks.onList = async () => [
      { providerRef: "test-invoice-of-nobody", reference: null },
    ];
    await Promise.all([runOf(stand), runOf(stand)]);

    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "UNCONFIRMED" });
    expect(observers.linesOf("billing.renewal.unanswered")).toHaveLength(1);
  });
});

describe("a run repeated at once", () => {
  it("finds nothing left to charge or to end", async () => {
    const { stand } = await createSubscriber(ids);

    await createNeighbours(stand, 1, false);
    payCharges(stand);

    expect(await runOf(stand)).toMatchObject({ ended: 1, charges: { paid: 1 } });
    expect(await runOf(stand)).toMatchObject({ ended: 0, charges: { paid: 0, notCharged: 0 } });
    expect(countCharges(stand)).toBe(1);
    await expectChargedOnce(stand);
  });
});
