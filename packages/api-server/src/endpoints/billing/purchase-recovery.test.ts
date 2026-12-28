import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listLiveEnrollments,
  listTransactions,
  PAID_AT,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_MINUTE,
  openPage,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { createProductOnSale, listPurchases, readPurchase } from "../../test/storefront-fixtures";

const MOST_ASKED_ABOUT = 5;

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const start = ({ api, buyer, onSale }: PurchaseStand) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }));

const elsewhere = async (stand: PurchaseStand): Promise<PurchaseStand> => ({
  ...stand,
  onSale: await createProductOnSale(ids),
});

const createOpenElsewhere = async (
  stand: PurchaseStand,
): Promise<InvoicedPurchase & { place: PurchaseStand }> => {
  const place = await elsewhere(stand);
  const invoiced = await createInvoicedPurchase(place);

  stand.clock.advance(MS_PER_MINUTE);

  return { place, ...invoiced };
};

const expectItsPage = async (
  stand: PurchaseStand,
  outcome: Awaited<ReturnType<typeof start>>,
): Promise<void> => {
  const page = stand.payment.invoices.at(-1);

  expect(outcome).toMatchObject({ kind: "answered", answer: { pageUrl: page?.pageUrl } });
  expect((await listPurchases(stand.buyer.id)).at(-1)).toMatchObject({
    productId: stand.onSale.product.id,
    stage: "OPEN",
  });
};

const expectApplied = async (
  { buyer, onSale }: PurchaseStand,
  purchaseId: string,
): Promise<void> => {
  expect(await readPurchase(purchaseId)).toMatchObject({
    stage: "PAID",
    deliveredAt: expect.any(Date),
  });
  expect(await readSubscriptionTo(buyer.id, onSale)).toMatchObject({ status: "ACTIVE" });
  expect(await listLiveEnrollments(buyer.id)).toMatchObject([{ planId: onSale.plans[0]?.id }]);
};

describe("a paid invoice that no message told of", () => {
  it("is applied by the next start of the same product, which is refused once", async () => {
    const stand = await createPurchaseStand(ids);
    const { invoice, purchase } = await openPage(stand);

    payInvoice(invoice, PAID_AT);
    stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));

    expect(await start(stand)).toMatchObject({
      kind: "refused",
      code: "PAYMENT_PROCESSING",
      statusCode: 409,
    });
    await expectApplied(stand, purchase.id);

    await expectItsPage(stand, await start(stand));
    expect((await listPurchases(stand.buyer.id)).at(-1)).toMatchObject({ kind: "EXTENSION" });
  });

  it("is applied by a start of another product, which goes on to its page", async () => {
    const stand = await createPurchaseStand(ids);
    const { place, purchase, invoice } = await createOpenElsewhere(stand);

    payInvoice(invoice, PAID_AT);
    stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));

    await expectItsPage(stand, await start(stand));
    await expectApplied(place, purchase.id);
  });

  it("is applied once by a message and a start that come together", async () => {
    const stand = await createPurchaseStand(ids);
    const { invoice, purchase } = await openPage(stand);

    payInvoice(invoice, PAID_AT);
    stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));
    await Promise.all([start(stand), stand.webhook.receive(stand.payment.tell(invoice))]);

    await expectApplied(stand, purchase.id);
    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
  });
});

describe("the door of a start", () => {
  it("closes an expired page of another product, so that it is asked about once", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase, invoice } = await createOpenElsewhere(stand);

    invoice.status = "EXPIRED";
    await start(stand);

    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "CLOSED" });
  });

  it("asks about the five oldest purchases at most", async () => {
    const stand = await createPurchaseStand(ids);
    const open: InvoicedPurchase[] = [];

    for (let index = 0; index <= MOST_ASKED_ABOUT; index++) {
      open.push(await createOpenElsewhere(stand));
    }

    await expectItsPage(stand, await start(stand));

    const asked = stand.payment.calls.flatMap(({ method, subject }) =>
      method === "fetchPurchase" ? [subject] : [],
    );

    expect(asked).toEqual(
      open.slice(0, MOST_ASKED_ABOUT).map(({ invoice }) => invoice.providerRef),
    );
  });

  it("stops at its first failure, reports it and lets the start go on", async () => {
    const stand = await createPurchaseStand(ids);
    const { reports, linesOf } = observeBilling();
    const paid = [await createOpenElsewhere(stand), await createOpenElsewhere(stand)];

    for (const { invoice } of paid) {
      payInvoice(invoice, PAID_AT);
    }

    stand.payment.hooks.beforeFetch = async () => {
      throw new TimeoutError("monobank did not answer in time");
    };

    await expectItsPage(stand, await start(stand));
    expect(stand.payment.countCalls("fetchPurchase")).toBe(1);
    expect(linesOf("billing.recovery.failed")).toHaveLength(1);
    expect(reports).toHaveLength(1);
    expect(await listTransactions(stand.buyer.id)).toEqual([]);
  });

  it("does not read the purchases of another athlete", async () => {
    const stand = await createPurchaseStand(ids);
    const other = { ...stand, buyer: await createTrackedBuyer(ids) };
    const own = await createOpenElsewhere(stand);
    const others = await createOpenElsewhere(other);

    payInvoice(own.invoice, PAID_AT);
    payInvoice(others.invoice, PAID_AT);
    await start(stand);

    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    expect(await listTransactions(other.buyer.id)).toEqual([]);
    expect(await readPurchase(others.purchase.id)).toEqual(others.purchase);
  });
});
