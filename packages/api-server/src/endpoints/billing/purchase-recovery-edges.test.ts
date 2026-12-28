import { type PurchaseStage } from "@prisma/client";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { type AppError, BadGatewayError, InternalServerError, TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  PAID_AT,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_MINUTE,
  openPage,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { createProductOnSale, readPurchase } from "../../test/storefront-fixtures";

const NOW = new Date(PAID_AT.getTime() + MS_PER_MINUTE);
const MOST_ASKED_ABOUT = 5;
const OUTAGE = new TimeoutError("monobank did not answer in time");
const PROCESSING = { kind: "refused", code: "PAYMENT_PROCESSING", statusCode: 409 };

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

const placeOpen = async (stand: PurchaseStand): Promise<InvoicedPurchase> => {
  const open = await createInvoicedPurchase(await elsewhere(stand));

  stand.clock.advance(MS_PER_MINUTE);

  return open;
};

const failReadsWith = ({ payment }: PurchaseStand, error: AppError): void => {
  payment.hooks.beforeFetch = async () => {
    throw error;
  };
};

const placeTold = async (stand: PurchaseStand, stage: PurchaseStage): Promise<InvoicedPurchase> => {
  const told = await createInvoicedPurchase(stand, { stage });

  payInvoice(told.invoice, PAID_AT);
  failReadsWith(stand, OUTAGE);
  expect(await outcomeOf(stand.webhook.receive(stand.payment.tell(told.invoice)))).toMatchObject({
    code: "TIMEOUT",
  });
  stand.payment.hooks.beforeFetch = undefined;
  stand.clock.advance(MS_PER_MINUTE);

  return told;
};

describe("the door of a start past an answer that we cannot read", () => {
  it("goes on with the next purchase", async () => {
    const stand = await createStand();
    const unreadable = await placeOpen(stand);
    const paid = await placeOpen(stand);
    const { linesOf } = observeBilling();

    payInvoice(paid.invoice, PAID_AT);
    stand.payment.hooks.beforeFetch = async (invoice) => {
      if (invoice === unreadable.invoice) {
        throw new BadGatewayError("monobank sent an invoice we cannot read", { issues: [] });
      }
    };

    expect(await start(stand)).toMatchObject({ kind: "answered" });
    expect(await readPurchase(paid.purchase.id)).toMatchObject({ stage: "PAID" });
    expect(linesOf("billing.recovery.failed")).toMatchObject([
      { data: { purchaseId: unreadable.purchase.id } },
    ]);
  });
});

describe("the door of a start with more to ask about than its five places", () => {
  it("reaches the youngest one that a message told is paid", async () => {
    const stand = await createStand();

    for (let index = 0; index < MOST_ASKED_ABOUT; index++) {
      await placeOpen(stand);
    }

    const told = await placeTold(await elsewhere(stand), "CLOSED");

    expect(await start(stand)).toMatchObject({ kind: "answered" });
    expect(await readPurchase(told.purchase.id)).toMatchObject({ stage: "PAID" });
  });

  it("reaches the asked product's own one before all others", async () => {
    const stand = await createStand();

    for (let index = 0; index < MOST_ASKED_ABOUT; index++) {
      await placeTold(await elsewhere(stand), "CLOSED");
    }

    const asked = await placeTold(stand, "CLOSED");

    expect(await start(stand)).toMatchObject(PROCESSING);
    expect(await readPurchase(asked.purchase.id)).toMatchObject({ stage: "PAID" });
  });
});

describe("a start of a product that a message told is paid", () => {
  it.each<PurchaseStage>(["CLOSED", "UNCONFIRMED"])(
    "offers no page while the invoice of its %s purchase cannot be read",
    async (stage) => {
      const stand = await createStand();

      await placeTold(stand, stage);
      failReadsWith(stand, OUTAGE);

      expect(await start(stand)).toMatchObject(PROCESSING);
      expect(stand.payment.countCalls("createPurchase")).toBe(0);
    },
  );

  it("offers a page when Monobank rejects the read", async () => {
    const stand = await createStand();

    await placeTold(stand, "CLOSED");
    failReadsWith(stand, new InternalServerError("monobank rejected the request"));

    expect(await start(stand)).toMatchObject({ kind: "answered" });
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

    expect(await start(stand)).toMatchObject(PROCESSING);
    expect(await readPurchase(purchaseId)).toMatchObject({
      stage: "PAID",
      deliveredAt: expect.any(Date),
    });
    expect(await start(stand)).toMatchObject({ kind: "refused", code: "NOT_FOR_SALE" });
  });

  it("answers that it is processed also when the program cannot be delivered", async () => {
    const { stand, purchaseId } = await createTakenOff();
    const refusal = await refuseWrites({
      table: "lms_plan_enrollments",
      column: "athleteId",
      value: stand.buyer.id,
    });

    try {
      expect(await start(stand)).toMatchObject(PROCESSING);
      expect(await refusal.countRefused()).toBeGreaterThan(0);
    } finally {
      await refusal.allow();
    }

    expect(await readPurchase(purchaseId)).toMatchObject({ stage: "PAID", deliveredAt: null });
  });
});
