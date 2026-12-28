import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { type AppError, BadGatewayError, InternalServerError, TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice, refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createAppliedPurchase,
  createInvoicedPurchase,
  type InvoicedPurchase,
  listLiveEnrollments,
  listTransactions,
  PAID_AT,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  openPage,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { createProductOnSale, listPurchases, readPurchase } from "../../test/storefront-fixtures";

const NOW = new Date(PAID_AT.getTime() + MS_PER_MINUTE);
const RECOVERY_FAILED = "billing.recovery.failed";
const OUTAGE = new TimeoutError("monobank did not answer in time");

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createStand = async (): Promise<PurchaseStand> => {
  const stand = await createPurchaseStand(ids);

  stand.clock.set(NOW);

  return stand;
};

const start = ({ api, buyer, onSale }: PurchaseStand) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }));

const elsewhere = async (stand: PurchaseStand): Promise<PurchaseStand> => ({
  ...stand,
  onSale: await createProductOnSale(ids),
});

const createPaidElsewhere = async (stand: PurchaseStand): Promise<InvoicedPurchase> => {
  const paid = await createInvoicedPurchase(await elsewhere(stand));

  payInvoice(paid.invoice, PAID_AT);
  stand.clock.advance(MS_PER_MINUTE);

  return paid;
};

const loseTheMessage = async (
  { payment, webhook }: PurchaseStand,
  { invoice }: InvoicedPurchase,
): Promise<void> => {
  payment.hooks.beforeFetch = async () => {
    throw OUTAGE;
  };
  expect(await outcomeOf(webhook.receive(payment.tell(invoice)))).toMatchObject({
    code: "TIMEOUT",
  });
  payment.hooks.beforeFetch = undefined;
};

const whileUndeliverable = async <T>(
  { buyer }: PurchaseStand,
  work: () => Promise<T>,
): Promise<T> => {
  const refusal = await refuseWrites({
    table: "lms_plan_enrollments",
    column: "athleteId",
    value: buyer.id,
  });

  try {
    const result = await work();

    expect(await refusal.countRefused()).toBeGreaterThan(0);

    return result;
  } finally {
    await refusal.allow();
  }
};

const FAILURES_OF_ONE_PURCHASE: [name: string, error: AppError][] = [
  ["rejects its invoice", new InternalServerError("monobank rejected the request")],
  [
    "answers what we cannot read",
    new BadGatewayError("monobank sent an invoice we cannot read", { issues: [] }),
  ],
];

describe("the door of a start past a failure of one purchase", () => {
  it.each(FAILURES_OF_ONE_PURCHASE)(
    "goes on with the next one when Monobank %s",
    async (_name, error) => {
      const stand = await createStand();
      const broken = await createPaidElsewhere(stand);
      const paid = await createPaidElsewhere(stand);
      const { linesOf } = observeBilling();

      stand.payment.hooks.beforeFetch = async (invoice) => {
        if (invoice === broken.invoice) {
          throw error;
        }
      };

      expect(await start(stand)).toMatchObject({ kind: "answered" });
      expect(await readPurchase(paid.purchase.id)).toMatchObject({ stage: "PAID" });
      expect(linesOf(RECOVERY_FAILED)).toMatchObject([
        { data: { purchaseId: broken.purchase.id } },
      ]);
    },
  );

  it("goes on when the program of the first one cannot be delivered", async () => {
    const stand = await createStand();
    const place = await elsewhere(stand);
    const undelivered = await createAppliedPurchase(place);
    const paid = await createPaidElsewhere(stand);
    const refusal = await refuseWrites({
      table: "lms_plan_enrollments",
      column: "planId",
      value: place.onSale.plans[0]?.id ?? "",
    });

    try {
      await start(stand);
      expect(await refusal.countRefused()).toBeGreaterThan(0);
    } finally {
      await refusal.allow();
    }

    expect(await readPurchase(undelivered.purchase.id)).toMatchObject({ deliveredAt: null });
    expect(await readPurchase(paid.purchase.id)).toMatchObject({ deliveredAt: expect.any(Date) });
  });

  it("delivers what needs no call before it meets an outage", async () => {
    const stand = await createStand();

    await createPaidElsewhere(stand);

    const recorded = await createAppliedPurchase(await elsewhere(stand), {
      purchase: { createdAt: stand.clock.now() },
    });

    stand.payment.hooks.beforeFetch = async () => {
      throw OUTAGE;
    };
    await start(stand);

    expect(await readPurchase(recorded.purchase.id)).toMatchObject({
      deliveredAt: expect.any(Date),
    });
  });

  it("closes a declined page once its life is over", async () => {
    const stand = await createStand();
    const { purchase, invoice } = await createPaidElsewhere(stand);

    invoice.status = "FAILED";
    await start(stand);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "OPEN" });

    stand.clock.advance(2 * MS_PER_HOUR);
    await start(stand);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "CLOSED" });
  });

  it("takes an undelivered purchase back when a refund was told", async () => {
    const stand = await createStand();
    const paid = await createAppliedPurchase(stand);

    refundInvoice(paid.invoice, NOW);
    await loseTheMessage(stand, paid);
    await start(await elsewhere(stand));

    expect(await listTransactions(stand.buyer.id)).toMatchObject([
      { kind: "ONE_OFF" },
      { kind: "REFUND" },
    ]);
    expect(await listLiveEnrollments(stand.buyer.id)).toEqual([]);
  });
});

describe("a start of a product whose program is not delivered", () => {
  const PROCESSING = { kind: "refused", code: "PAYMENT_PROCESSING" };

  it("sells no second period when its delivery fails again", async () => {
    const stand = await createStand();

    await createAppliedPurchase(stand);

    expect(await whileUndeliverable(stand, () => start(stand))).toMatchObject(PROCESSING);
    expect(stand.payment.countCalls("createPurchase")).toBe(0);
  });

  it("sells no second period when the door records the payment and cannot deliver", async () => {
    const stand = await createStand();
    const paid = await createInvoicedPurchase(stand, { stage: "UNCONFIRMED" });

    payInvoice(paid.invoice, PAID_AT);
    await loseTheMessage(stand, paid);

    expect(await whileUndeliverable(stand, () => start(stand))).toMatchObject(PROCESSING);
    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    expect(stand.payment.countCalls("createPurchase")).toBe(0);
  });
});

describe("a start that the rules of the sale refuse over an open paid page", () => {
  const createTakenOff = async (): Promise<{ stand: PurchaseStand; purchaseId: string }> => {
    const stand = await createPurchaseStand(ids);
    const { invoice, purchase } = await openPage(stand);

    payInvoice(invoice, PAID_AT);
    stand.clock.set(NOW);
    await cleanupRaw.product.update({
      where: { id: stand.onSale.product.id },
      data: { isActive: false },
    });

    return { stand, purchaseId: purchase.id };
  };

  it("applies the payment and answers that it is processed", async () => {
    const { stand, purchaseId } = await createTakenOff();

    expect(await start(stand)).toMatchObject({ kind: "refused", code: "PAYMENT_PROCESSING" });
    expect(await readPurchase(purchaseId)).toMatchObject({
      stage: "PAID",
      deliveredAt: expect.any(Date),
    });
    expect(await start(stand)).toMatchObject({ kind: "refused", code: "NOT_FOR_SALE" });
  });

  it("answers that it is processed also when the program cannot be delivered", async () => {
    const { stand, purchaseId } = await createTakenOff();

    expect(await whileUndeliverable(stand, () => start(stand))).toMatchObject({
      kind: "refused",
      code: "PAYMENT_PROCESSING",
    });
    expect(await readPurchase(purchaseId)).toMatchObject({ stage: "PAID", deliveredAt: null });
  });

  it("answers the refusal and reports the read that failed", async () => {
    const { stand, purchaseId } = await createTakenOff();
    const { linesOf, reports } = observeBilling();

    stand.payment.hooks.beforeFetch = async () => {
      throw OUTAGE;
    };

    expect(await start(stand)).toMatchObject({ kind: "refused", code: "NOT_FOR_SALE" });
    expect(linesOf(RECOVERY_FAILED)).toMatchObject([{ data: { purchaseId } }]);
    expect(reports).toHaveLength(1);
  });
});

describe("a price that became free after the start had read it", () => {
  it("is asked for again and opens no invoice", async () => {
    const stand = await createStand();
    const { purchase } = await createPaidElsewhere(stand);

    stand.payment.hooks.beforeFetch = async () => {
      await cleanupRaw.price.update({
        where: { id: stand.onSale.price.id },
        data: { amountCents: 0 },
      });
    };

    expect(await start(stand)).toMatchObject({ kind: "refused", code: "PURCHASE_IN_PROGRESS" });
    expect(await listPurchases(stand.buyer.id)).toMatchObject([{ id: purchase.id }]);
    expect(stand.payment.countCalls("createPurchase")).toBe(0);
  });
});
