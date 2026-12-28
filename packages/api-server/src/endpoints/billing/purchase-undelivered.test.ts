import { afterAll, describe, expect, it } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listLiveEnrollments,
  listTransactions,
  PAID_AT,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { listPurchases, readPurchase } from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createPaid = async (
  stage: "OPEN" | "CLOSED" | "PAID",
): Promise<{ stand: PurchaseStand; paid: InvoicedPurchase }> => {
  const stand = await createPurchaseStand(ids);
  const paid = await createInvoicedPurchase(stand, { stage });

  payInvoice(paid.invoice, PAID_AT);
  stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));

  return { stand, paid };
};

const start = ({ api, buyer, onSale }: PurchaseStand) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }));

const failEveryRead = ({ payment }: PurchaseStand): void => {
  payment.hooks.beforeFetch = async () => {
    throw new TimeoutError("monobank did not answer in time");
  };
};

const whileNoProgramCanBeGiven = async (
  { buyer }: PurchaseStand,
  work: () => Promise<void>,
): Promise<void> => {
  const refusal = await refuseWrites({
    table: "lms_plan_enrollments",
    column: "athleteId",
    value: buyer.id,
  });

  try {
    await work();
    expect(await refusal.countRefused()).toBeGreaterThan(0);
  } finally {
    await refusal.allow();
  }
};

const expectNoSecondPayment = async (stand: PurchaseStand): Promise<void> => {
  expect(await start(stand)).toMatchObject({
    kind: "refused",
    code: "PAYMENT_PROCESSING",
    statusCode: 409,
  });
  expect(stand.payment.countCalls("createPurchase")).toBe(0);
  expect(await listPurchases(stand.buyer.id)).toHaveLength(1);
};

describe("a start of a product that is paid for and whose program is not there", () => {
  it("offers no second payment when the payment was written down by this start", async () => {
    const { stand, paid } = await createPaid("CLOSED");

    failEveryRead(stand);
    await expect(stand.webhook.receive(stand.payment.tell(paid.invoice))).rejects.toMatchObject({
      code: "TIMEOUT",
    });
    stand.payment.hooks.beforeFetch = undefined;

    await whileNoProgramCanBeGiven(stand, () => expectNoSecondPayment(stand));

    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    expect(await readPurchase(paid.purchase.id)).toMatchObject({
      stage: "PAID",
      deliveredAt: null,
    });
  });

  it("offers no second payment when the payment was written down by a message before", async () => {
    const { stand, paid } = await createPaid("OPEN");

    await whileNoProgramCanBeGiven(stand, async () => {
      await Promise.allSettled([stand.webhook.receive(stand.payment.tell(paid.invoice))]);
      expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
      await expectNoSecondPayment(stand);
    });
  });

  it("offers no second payment when the paid invoice cannot be read", async () => {
    const { stand } = await createPaid("PAID");

    failEveryRead(stand);

    await expectNoSecondPayment(stand);
  });

  it("goes on to its page once the program that a message left is given", async () => {
    const { stand, paid } = await createPaid("OPEN");

    await whileNoProgramCanBeGiven(stand, async () => {
      await Promise.allSettled([stand.webhook.receive(stand.payment.tell(paid.invoice))]);
    });

    expect(await start(stand)).toMatchObject({
      kind: "answered",
      answer: { pageUrl: stand.payment.invoices.at(-1)?.pageUrl },
    });
    expect(await listLiveEnrollments(stand.buyer.id)).toHaveLength(1);
    expect(await listPurchases(stand.buyer.id)).toMatchObject([
      { id: paid.purchase.id, stage: "PAID", deliveredAt: expect.any(Date) },
      { stage: "OPEN", kind: "EXTENSION" },
    ]);
  });
});
