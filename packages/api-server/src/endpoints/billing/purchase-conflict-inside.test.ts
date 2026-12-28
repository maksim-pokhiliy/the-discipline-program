import { afterAll, describe, expect, it } from "vitest";

import { AppError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { invoiceStateOf, payInvoice } from "../../test/fake-payment";
import {
  createInvoicedPurchase,
  listTransactions,
  PAID_AT,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { createProductOnSale, listPurchases } from "../../test/storefront-fixtures";

import { recordPayment } from "./payment-record";
import { deliverPurchase } from "./purchase-delivery";

const UNREADABLE_ID = "\u0000";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createFreeStand = async (): Promise<PurchaseStand> =>
  createPurchaseStand(ids, await createProductOnSale(ids, { price: { amountCents: 0 } }));

const start = ({ api, buyer, onSale }: PurchaseStand) =>
  api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false });

const isServerErrorOfOurs = (error: unknown): boolean =>
  error instanceof AppError && error.statusCode >= 500;

const startOverAConflict = async (
  stand: PurchaseStand,
  table: "app_transactions" | "app_purchases" | "lms_plan_enrollments",
): Promise<void> => {
  const refusal = await refuseWrites({
    table,
    column: table === "lms_plan_enrollments" ? "athleteId" : "userId",
    value: stand.buyer.id,
    errorCode: "unique_violation",
  });

  try {
    await expect(start(stand)).rejects.toSatisfy(isServerErrorOfOurs);
    expect(await refusal.countRefused()).toBeGreaterThan(0);
  } finally {
    await refusal.allow();
  }
};

describe("a conflict inside a transaction of a start", () => {
  it("is a server error when a paid page is written down", async () => {
    const stand = await createPurchaseStand(ids);
    const { invoice } = await createInvoicedPurchase(stand);

    payInvoice(invoice, PAID_AT);
    stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));
    await startOverAConflict(stand, "app_transactions");

    expect(await listTransactions(stand.buyer.id)).toEqual([]);
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toBeNull();
  });

  it("is a server error when a free purchase is written down", async () => {
    const stand = await createFreeStand();

    await startOverAConflict(stand, "app_purchases");

    expect(await listPurchases(stand.buyer.id)).toEqual([]);
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toBeNull();
  });

  it("is a server error when the program of a free purchase is given", async () => {
    const stand = await createFreeStand();

    await startOverAConflict(stand, "lms_plan_enrollments");

    expect(await listPurchases(stand.buyer.id)).toMatchObject([
      { stage: "PAID", deliveredAt: null },
    ]);
  });
});

const withUnreadableId = (buyer: PurchaseStand["buyer"]): PurchaseStand["buyer"] => ({
  ...buyer,
  id: UNREADABLE_ID,
});

type FailingRead = [name: string, read: (stand: PurchaseStand) => Promise<unknown>];

const FAILING_READS: FailingRead[] = [
  [
    "a free start",
    async ({ buyer }) => start({ ...(await createFreeStand()), buyer: withUnreadableId(buyer) }),
  ],
  ["a priced start", (stand) => start({ ...stand, buyer: withUnreadableId(stand.buyer) })],
  ["a delivery", () => deliverPurchase(UNREADABLE_ID, PAID_AT)],
  [
    "a payment",
    async (stand) => {
      const { invoice } = await createInvoicedPurchase(stand);

      payInvoice(invoice, PAID_AT);

      return recordPayment({
        purchaseId: UNREADABLE_ID,
        state: invoiceStateOf(invoice),
        now: PAID_AT,
      });
    },
  ],
];

describe("a read that the database refuses", () => {
  it.each(FAILING_READS)("ends %s with a server error of ours", async (_name, read) => {
    const stand = await createPurchaseStand(ids);

    await expect(read(stand)).rejects.toSatisfy(isServerErrorOfOurs);
  });
});
