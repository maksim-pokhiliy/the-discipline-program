import { afterAll, describe, expect, it } from "vitest";

import { InternalServerError, TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listTransactions,
  PAID_AT,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { createProductOnSale, listPurchases, readPurchase } from "../../test/storefront-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

const PROCESSING = { kind: "refused", code: "PAYMENT_PROCESSING", statusCode: 409 };
const APPLIED = { stage: "PAID", deliveredAt: expect.any(Date) };

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const start = ({ api, buyer, onSale }: PurchaseStand) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }));

const createToldPayment = async (
  stage: "CLOSED" | "UNCONFIRMED",
): Promise<{ stand: PurchaseStand; paid: InvoicedPurchase }> => {
  const stand = await createPurchaseStand(ids);
  const paid = await createInvoicedPurchase(stand, { stage });

  payInvoice(paid.invoice, PAID_AT);
  stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));
  await loseMessage(stand, paid.invoice);

  return { stand, paid };
};

const STAGES = ["CLOSED", "UNCONFIRMED"] as const;

const expectNoPageOffered = async (stand: PurchaseStand): Promise<void> => {
  expect(await start(stand)).toMatchObject(PROCESSING);
  expect(stand.payment.countCalls("createPurchase")).toBe(0);
  expect(await listPurchases(stand.buyer.id)).toHaveLength(1);
  expect(await listTransactions(stand.buyer.id)).toEqual([]);
};

describe("a start of a product whose success was told and could not be applied", () => {
  it.each(STAGES)("offers no page when Monobank does not answer: %s", async (stage) => {
    const { stand } = await createToldPayment(stage);

    stand.payment.hooks.beforeFetch = async () => {
      throw new TimeoutError("monobank did not answer in time");
    };

    await expectNoPageOffered(stand);
  });

  it("offers no page when the status read is behind the message", async () => {
    const { stand, paid } = await createToldPayment("CLOSED");

    paid.invoice.status = "PROCESSING";

    await expectNoPageOffered(stand);
  });

  it("offers no page when the payment cannot be written down", async () => {
    const { stand } = await createToldPayment("CLOSED");
    const refusal = await refuseWrites({
      table: "app_transactions",
      column: "userId",
      value: stand.buyer.id,
    });

    try {
      await expectNoPageOffered(stand);
      expect(await refusal.countRefused()).toBeGreaterThan(0);
    } finally {
      await refusal.allow();
    }
  });

  it("goes on to its page when Monobank rejects the status read", async () => {
    const { stand } = await createToldPayment("CLOSED");

    stand.payment.hooks.beforeFetch = async () => {
      throw new InternalServerError("monobank rejected the request");
    };

    expect(await start(stand)).toMatchObject({
      kind: "answered",
      answer: { pageUrl: stand.payment.invoices.at(-1)?.pageUrl },
    });
    expect(stand.payment.countCalls("createPurchase")).toBe(1);
  });
});

describe("a start whose door applies the payment of the asked product", () => {
  it("says so once, also when the door goes on to another purchase", async () => {
    const { stand, paid } = await createToldPayment("CLOSED");
    const other = await createInvoicedPurchase({
      ...stand,
      onSale: await createProductOnSale(ids),
    });

    payInvoice(other.invoice, PAID_AT);

    expect(await start(stand)).toMatchObject(PROCESSING);
    expect(stand.payment.countCalls("createPurchase")).toBe(0);
    expect(await readPurchase(paid.purchase.id)).toMatchObject(APPLIED);
    expect(await readPurchase(other.purchase.id)).toMatchObject(APPLIED);
    expect(await start(stand)).toMatchObject({ kind: "answered" });
  });
});
