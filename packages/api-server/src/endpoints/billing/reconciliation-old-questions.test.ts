import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ASKED_FORMS, FAULTS, linesNaming } from "../../test/billing-fault-fixtures";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  createNeighbour,
  listRenewals,
  payCharges,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after, createInvoicedRenewal } from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";

const OLDER_THAN_A_DAY = MS_PER_DAY + MS_PER_MINUTE;
const YOUNGER_THAN_A_DAY = MS_PER_DAY - MS_PER_MINUTE;
const HOURS_OF_ONE_ERROR = 22;
const HOURS_TO_THREE_DAYS = 50;
const MOST_ERRORS_OF_THREE_DAYS = 4;
const DUE_ROWS = 2;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createDueRows = async (stand: PurchaseStand): Promise<PurchaseStand[]> => {
  const rows: PurchaseStand[] = [];

  for (let place = 0; place < DUE_ROWS; place++) {
    rows.push(
      await createNeighbour(ids, stand, { endsAt: after(PURCHASE_NOW, -place * MS_PER_MINUTE) }),
    );
  }

  return rows;
};

const CASES = ASKED_FORMS.flatMap((form) => FAULTS.map((fault) => ({ ...form, ...fault })));

describe("a question older than a day that Monobank never answers", () => {
  it.each(CASES)(
    "does not keep the due rows from their charge: $asked, $fault",
    async (failing) => {
      const stand = await createPurchaseStand(ids);
      const { purchaseId, fail } = await failing.create(ids, stand, OLDER_THAN_A_DAY);
      const rows = await createDueRows(stand);
      const { stage } = await readPurchase(purchaseId);

      payCharges(stand);
      fail(await failing.toError());

      const { questions, charges } = await runOf(stand);

      expect(charges).toMatchObject({ paid: DUE_ROWS });
      expect(questions).toMatchObject({ stoppedBy: null });
      expect(countCharges(stand)).toBe(DUE_ROWS);

      for (const row of rows) {
        expect(await listRenewals(row)).toMatchObject([{ stage: "PAID" }]);
      }

      expect(await readPurchase(purchaseId)).toMatchObject({ stage, failureCode: null });
    },
  );

  it.each(CASES)(
    "keeps its stage and is an error once a day that names it: $asked, $fault",
    async (failing) => {
      const stand = await createPurchaseStand(ids);
      const { purchaseId, fail } = await failing.create(ids, stand, OLDER_THAN_A_DAY);
      const { stage } = await readPurchase(purchaseId);
      const error = await failing.toError();

      payCharges(stand);
      fail(error);
      await runOf(stand);

      const told = linesNaming(observers, "error", purchaseId);

      expect(told).toHaveLength(1);
      expect(told[0]).toContain(error.code);

      await runHourly(stand, HOURS_OF_ONE_ERROR);
      expect(linesNaming(observers, "error", purchaseId)).toHaveLength(1);

      await runHourly(stand, HOURS_TO_THREE_DAYS);

      const { length } = linesNaming(observers, "error", purchaseId);

      expect(length).toBeGreaterThan(1);
      expect(length).toBeLessThanOrEqual(MOST_ERRORS_OF_THREE_DAYS);
      expect(await readPurchase(purchaseId)).toMatchObject({ stage, failureCode: null });
      expect(countCharges(stand)).toBe(0);
    },
  );
});

describe("a question younger than a day that Monobank does not answer", () => {
  it.each(CASES)(
    "ends the list, charges nobody and is a warning that names it: $asked, $fault",
    async (failing) => {
      const stand = await createPurchaseStand(ids);
      const { purchaseId, fail } = await failing.create(ids, stand, YOUNGER_THAN_A_DAY);
      const { stage } = await readPurchase(purchaseId);
      const error = await failing.toError();

      await createDueRows(stand);
      payCharges(stand);
      fail(error);

      const { questions, charges } = await runOf(stand);

      expect(questions).toMatchObject({ stoppedBy: failing.stoppedBy });
      expect(charges).toMatchObject({ paid: 0, unanswered: 0 });
      expect(countCharges(stand)).toBe(0);
      expect(await readPurchase(purchaseId)).toMatchObject({ stage, failureCode: null });

      const warnings = linesNaming(observers, "warn", purchaseId);

      expect(warnings).not.toEqual([]);
      expect(warnings.join()).toContain(error.code);
      expect(linesNaming(observers, "error", purchaseId)).toEqual([]);
    },
  );
});

describe("the order of the questions", () => {
  it("puts the ones older than a day behind the younger ones", async () => {
    const stand = await createPurchaseStand(ids);
    const askedAnHourAgo = { checkedAt: after(PURCHASE_NOW, -MS_PER_HOUR) };
    const [chargedLongAgo, chargedLately, openedLongAgo, openedLately] = [
      await createNeighbour(ids, stand, { endsAt: after(PURCHASE_NOW, -OLDER_THAN_A_DAY) }),
      await createNeighbour(ids, stand, { endsAt: after(PURCHASE_NOW, -YOUNGER_THAN_A_DAY) }),
      await createNeighbour(ids, stand, { form: "expired" }),
      await createNeighbour(ids, stand, { form: "expired" }),
    ];
    const older = [
      await createInvoicedRenewal(chargedLongAgo, { ageMs: OLDER_THAN_A_DAY }),
      await createInvoicedPurchase(openedLongAgo, {
        createdAt: after(PURCHASE_NOW, -OLDER_THAN_A_DAY - MS_PER_HOUR),
        expiresAt: after(PURCHASE_NOW, -OLDER_THAN_A_DAY),
      }),
    ];
    const younger = [
      await createInvoicedRenewal(chargedLately, {
        ageMs: YOUNGER_THAN_A_DAY,
        purchase: askedAnHourAgo,
      }),
      await createInvoicedPurchase(openedLately, {
        createdAt: after(PURCHASE_NOW, -YOUNGER_THAN_A_DAY - MS_PER_HOUR),
        expiresAt: after(PURCHASE_NOW, -YOUNGER_THAN_A_DAY),
        ...askedAnHourAgo,
      }),
    ];

    await runOf(stand);

    const asked = stand.payment.calls.map(({ subject }) => subject);
    const refsOf = (records: typeof older) => records.map(({ invoice }) => invoice.providerRef);

    expect(new Set(asked.slice(0, younger.length))).toEqual(new Set(refsOf(younger)));
    expect(new Set(asked.slice(younger.length))).toEqual(new Set(refsOf(older)));
  });
});
