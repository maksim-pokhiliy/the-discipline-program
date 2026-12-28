import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { InternalServerError, TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import {
  createAppliedPurchase,
  createInvoicedPurchase,
  type InvoicedPurchase,
  PAID_AT,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { type RefusedWrites, refuseWrites } from "../../test/refused-writes";
import { createProductOnSale, readPurchase } from "../../test/storefront-fixtures";

const RECOVERY_FAILED = "billing.recovery.failed";

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

type Placed = InvoicedPurchase & { place: PurchaseStand };

const placePaid = async (
  stand: PurchaseStand,
  stage: "OPEN" | "CLOSED" = "OPEN",
): Promise<Placed> => {
  const place = { ...stand, onSale: await createProductOnSale(ids) };
  const paid = await createInvoicedPurchase(place, { stage });

  payInvoice(paid.invoice, PAID_AT);
  stand.clock.advance(MS_PER_MINUTE);

  return { ...paid, place };
};

const placeUndelivered = async (stand: PurchaseStand): Promise<Placed> => {
  const place = { ...stand, onSale: await createProductOnSale(ids) };
  const applied = await createAppliedPurchase(place, {
    purchase: { createdAt: stand.clock.now() },
  });

  stand.clock.advance(MS_PER_MINUTE);

  return { ...applied, place };
};

const planIdOf = ({ place }: Placed): string => {
  const [plan] = place.onSale.plans;

  if (plan === undefined) {
    throw new Error("the product on sale has no plan");
  }

  return plan.id;
};

const refuseItsProgram = (placed: Placed): Promise<RefusedWrites> =>
  refuseWrites({ table: "lms_plan_enrollments", column: "planId", value: planIdOf(placed) });

const refuseItsPayment = ({ place }: Placed): Promise<RefusedWrites> =>
  refuseWrites({ table: "app_subscriptions", column: "productId", value: place.onSale.product.id });

const expectPageOfAnotherProduct = async (stand: PurchaseStand): Promise<void> => {
  const { api, buyer, onSale, payment } = stand;
  const outcome = await outcomeOf(
    api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }),
  );

  expect(outcome).toMatchObject({
    kind: "answered",
    answer: { pageUrl: payment.invoices.at(-1)?.pageUrl },
  });
  expect(payment.countCalls("createPurchase")).toBe(1);
};

const DELIVERED = { stage: "PAID", deliveredAt: expect.any(Date) };

describe("the door of a start, over a purchase that fails by itself", () => {
  it("finishes the next one after a rejected status read, and reports the first", async () => {
    const stand = await createPurchaseStand(ids);
    const rejected = await placePaid(stand);
    const next = await placePaid(stand);
    const { linesOf } = observeBilling();

    stand.payment.hooks.beforeFetch = async (invoice) => {
      if (invoice === rejected.invoice) {
        throw new InternalServerError("monobank rejected the request");
      }
    };

    await expectPageOfAnotherProduct(stand);

    expect(await readPurchase(next.purchase.id)).toMatchObject(DELIVERED);
    expect(await readPurchase(rejected.purchase.id)).toEqual(rejected.purchase);
    expect(linesOf(RECOVERY_FAILED)).toHaveLength(1);
  });

  it("finishes the next one after a payment that is not confirmed, and reports it", async () => {
    const stand = await createPurchaseStand(ids);
    const unconfirmed = await placePaid(stand, "CLOSED");
    const next = await placePaid(stand);
    const message = stand.payment.tell(unconfirmed.invoice);

    unconfirmed.invoice.status = "PROCESSING";

    expect(await outcomeOf(stand.webhook.receive(message))).toMatchObject({ statusCode: 502 });

    const { linesOf } = observeBilling();

    await expectPageOfAnotherProduct(stand);

    expect(await readPurchase(next.purchase.id)).toMatchObject(DELIVERED);
    expect(await readPurchase(unconfirmed.purchase.id)).toMatchObject({ stage: "CLOSED" });
    expect(linesOf(RECOVERY_FAILED)).toHaveLength(1);
  });

  it.each([
    ["a payment that could not be written down", placePaid, refuseItsPayment],
    ["a program that could not be given with its payment", placePaid, refuseItsProgram],
    ["a program that was only left to deliver", placeUndelivered, refuseItsProgram],
  ])("finishes the next ones after %s, and reports it", async (_name, placeFailing, refuse) => {
    const stand = await createPurchaseStand(ids);
    const failing = await placeFailing(stand);
    const undelivered = await placeUndelivered(stand);
    const open = await placePaid(stand);
    const { linesOf } = observeBilling();
    const refusal = await refuse(failing);

    try {
      await expectPageOfAnotherProduct(stand);
      expect(await refusal.countRefused()).toBeGreaterThan(0);
    } finally {
      await refusal.allow();
    }

    expect(await readPurchase(undelivered.purchase.id)).toMatchObject(DELIVERED);
    expect(await readPurchase(open.purchase.id)).toMatchObject(DELIVERED);
    expect(await readPurchase(failing.purchase.id)).toMatchObject({ deliveredAt: null });
    expect(linesOf(RECOVERY_FAILED)).toHaveLength(1);
  });
});

describe("the door of a start, while Monobank does not answer", () => {
  it("still delivers what needs no status read, though it is the youngest", async () => {
    const stand = await createPurchaseStand(ids);
    const open = await placePaid(stand);
    const undelivered = await placeUndelivered(stand);

    stand.payment.hooks.beforeFetch = async () => {
      throw new TimeoutError("monobank did not answer in time");
    };

    await expectPageOfAnotherProduct(stand);

    expect(await readPurchase(undelivered.purchase.id)).toMatchObject(DELIVERED);
    expect(await readPurchase(open.purchase.id)).toEqual(open.purchase);
  });
});
