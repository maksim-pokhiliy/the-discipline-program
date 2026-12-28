import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice, refundInvoice } from "../../test/fake-payment";
import {
  createAppliedPurchase,
  createInvoicedPurchase,
  listEventsOf,
  listLiveEnrollments,
  listTransactions,
  PAID_AT,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { createProductOnSale, readPurchase } from "../../test/storefront-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

const NOW = new Date(PAID_AT.getTime() + MS_PER_MINUTE);

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createStand = async (): Promise<PurchaseStand> => {
  const stand = await createPurchaseStand(ids);

  stand.clock.set(NOW);

  return stand;
};

const startAnotherProduct = async (stand: PurchaseStand): Promise<void> => {
  const { product, price } = await createProductOnSale(ids);
  const outcome = await outcomeOf(
    stand.api.start(stand.buyer.id, { priceId: price.id, autoRenew: false }),
  );

  expect(outcome).toMatchObject({
    kind: "answered",
    answer: { pageUrl: stand.payment.invoices.at(-1)?.pageUrl },
  });
  expect(stand.payment.invoices.at(-1)?.input.basketLine.code).toBe(product.id);
};

const readRefundedCents = async ({ buyer }: PurchaseStand): Promise<number> =>
  (await listTransactions(buyer.id))
    .filter(({ kind }) => kind === "REFUND")
    .reduce((total, { amountCents }) => total + amountCents, 0);

describe("a program that failed at its success message, whose money came back since", () => {
  it("is refunded and never given by the next start", async () => {
    const stand = await createStand();
    const { purchase, invoice } = await createInvoicedPurchase(stand);

    payInvoice(invoice, PAID_AT);

    const refusal = await refuseWrites({
      table: "lms_plan_enrollments",
      column: "athleteId",
      value: stand.buyer.id,
    });

    try {
      await Promise.allSettled([stand.webhook.receive(stand.payment.tell(invoice))]);
      expect(await refusal.countRefused()).toBeGreaterThan(0);
    } finally {
      await refusal.allow();
    }

    stand.clock.advance(MS_PER_MINUTE);
    refundInvoice(invoice, stand.clock.now());
    await loseMessage(stand, invoice);
    stand.clock.advance(MS_PER_MINUTE);
    await startAnotherProduct(stand);

    expect(await listTransactions(stand.buyer.id)).toMatchObject([
      { kind: "ONE_OFF" },
      { kind: "REFUND", amountCents: purchase.amountCents },
    ]);
    expect(await listLiveEnrollments(stand.buyer.id)).toEqual([]);
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      status: "EXPIRED",
    });
    expect(await readPurchase(purchase.id)).toMatchObject({ deliveredAt: expect.any(Date) });
  });
});

describe("messages that were worked", () => {
  it("ask for no read at the next start when the payment was first seen refunded", async () => {
    const stand = await createStand();
    const { purchase, invoice } = await createInvoicedPurchase(stand);

    refundInvoice(invoice, NOW);
    await stand.webhook.receive(stand.payment.tell(invoice));
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "CLOSED" });

    const readsBefore = stand.payment.countCalls("fetchPurchase");

    await startAnotherProduct(stand);

    expect(stand.payment.countCalls("fetchPurchase")).toBe(readsBefore);
  });

  it("ask for no read at the next start when a delivered payment came back later", async () => {
    const stand = await createStand();
    const { invoice } = await createInvoicedPurchase(stand);

    payInvoice(invoice, PAID_AT);
    await stand.webhook.receive(stand.payment.tell(invoice));
    stand.clock.advance(MS_PER_MINUTE);
    refundInvoice(invoice, stand.clock.now());
    await stand.webhook.receive(stand.payment.tell(invoice));

    const readsBefore = stand.payment.countCalls("fetchPurchase");

    await startAnotherProduct(stand);

    expect(stand.payment.countCalls("fetchPurchase")).toBe(readsBefore);
  });
});

describe("a refund that was told and that the door of a start does not see yet", () => {
  it("is waited for when it was told in full", async () => {
    const stand = await createStand();
    const { purchase, invoice } = await createAppliedPurchase(stand, {
      purchase: { deliveredAt: PAID_AT },
    });

    await loseMessage(stand, invoice, {
      status: "REFUNDED",
      returnedCents: purchase.amountCents,
    });
    stand.clock.advance(MS_PER_MINUTE);
    await startAnotherProduct(stand);

    expect(await listEventsOf(ids, invoice)).toMatchObject([{ processedAt: null }]);

    refundInvoice(invoice, NOW);
    stand.clock.advance(MS_PER_MINUTE);
    await startAnotherProduct(stand);

    expect(await readRefundedCents(stand)).toBe(purchase.amountCents);
    expect(await listEventsOf(ids, invoice)).toMatchObject([{ processedAt: expect.any(Date) }]);
  });

  it("is waited for up to the greatest of the sums that were told", async () => {
    const stand = await createStand();
    const { invoice } = await createAppliedPurchase(stand, { purchase: { deliveredAt: PAID_AT } });

    for (const returnedCents of [40_000, 70_000, 50_000]) {
      await loseMessage(stand, invoice, { returnedCents });
      stand.clock.advance(MS_PER_MINUTE);
    }

    refundInvoice(invoice, NOW, 50_000);
    await startAnotherProduct(stand);

    const greatest = (await listEventsOf(ids, invoice))[1];

    expect(greatest).toMatchObject({ processedAt: null });

    refundInvoice(invoice, NOW, 70_000);
    stand.clock.advance(MS_PER_MINUTE);
    await startAnotherProduct(stand);

    expect(await readRefundedCents(stand)).toBe(70_000);
    expect((await listEventsOf(ids, invoice)).map(({ processedAt }) => processedAt)).toEqual([
      expect.any(Date),
      expect.any(Date),
      expect.any(Date),
    ]);
  });
});
