import { type ChargeStarter } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  listRenewalPayments,
  payCharges,
  readRow,
  runOf,
} from "../../test/billing-run-fixtures";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import {
  createInGrace,
  GRACE_OPENED_AT,
  PAID_ONWARDS_TO,
  periodOf,
  PROCESSING_409,
  retry,
} from "../../test/own-charge-fixtures";
import { type InvoicedPurchase } from "../../test/payment-fixtures";
import { MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import { after, createInvoicedRenewal } from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";

const HOURS_INTO_THE_GRACE = 30;

const OLDER_PAGES: [startedBy: ChargeStarter, ageHours: number][] = [
  ["RUN", 30],
  ["ATHLETE", 28],
  ["ATHLETE", 26],
  ["ATHLETE", 20],
  ["RUN", 6],
];

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const closePage = (
  stand: PurchaseStand,
  startedBy: ChargeStarter,
  ageHours: number,
): Promise<InvoicedPurchase> =>
  createInvoicedRenewal(stand, {
    stage: "CLOSED",
    failureCode: "CHALLENGE",
    ageMs: ageHours * MS_PER_HOUR,
    purchase: { startedBy },
  });

const createSixClosedPages = async () => {
  const { stand } = await createInGrace(ids);

  stand.clock.set(after(GRACE_OPENED_AT, HOURS_INTO_THE_GRACE * MS_PER_HOUR));

  for (const [startedBy, ageHours] of OLDER_PAGES) {
    await closePage(stand, startedBy, ageHours);
  }

  return { stand, newest: await closePage(stand, "ATHLETE", 2) };
};

type Door = (stand: PurchaseStand) => Promise<unknown>;

const DOORS: [name: string, press: Door][] = [
  ["a retry", retry],
  [
    "a start",
    ({ api, buyer, onSale }) => api.start(buyer.id, { priceId: onSale.price.id, autoRenew: true }),
  ],
];

describe("the newest of six closed confirmation pages, paid after its hour without a message", () => {
  it.each(DOORS)(
    "is found by %s, applied once, and nothing else is charged",
    async (_name, press) => {
      const { stand, newest } = await createSixClosedPages();

      payCharges(stand);
      payInvoice(newest.invoice, stand.clock.now());

      expect(await outcomeOf(press(stand))).toMatchObject(PROCESSING_409);

      await runOf(stand);

      expect(await readPurchase(newest.purchase.id)).toMatchObject({ stage: "PAID" });
      expect((await listRenewalPayments(stand)).map(periodOf)).toEqual([
        { periodStart: GRACE_OPENED_AT, periodEnd: PAID_ONWARDS_TO },
      ]);
      expect(await readRow(stand)).toMatchObject({ status: "ACTIVE", nextChargeAt: null });
      expect(countCharges(stand)).toBe(0);
      expect(stand.payment.countCalls("createPurchase")).toBe(0);
    },
  );
});
