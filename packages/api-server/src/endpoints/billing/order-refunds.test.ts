import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { refundInvoice } from "../../test/fake-payment";
import {
  cleanupOrderFixtures,
  createOrderStand,
  findAccount,
  listPurchasesFor,
  type OrderStand,
  readAccount,
  readOrder,
} from "../../test/order-fixtures";
import { buyAsStranger, type OpenedOrder, openOrder, tellOrder } from "../../test/order-flows";
import {
  createInvoicedPurchase,
  listLiveEnrollments,
  listTransactions,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE } from "../../test/purchase-stand";
import { readPurchase } from "../../test/storefront-fixtures";

const REFUNDED_FIRST = "billing.order.refunded_first";
const PART_CENTS = 40_000;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const expectRefundedFirst = async (stand: OrderStand, opened: OpenedOrder): Promise<void> => {
  expect(await readOrder(opened.order.id)).toMatchObject({
    stage: "REFUNDED",
    purchaseId: null,
    isAccountOpened: false,
  });
  expect(await findAccount(opened.email)).toBeNull();
  expect(await listPurchasesFor(stand)).toEqual([]);
  expect(observers.linesOf(REFUNDED_FIRST)).toHaveLength(1);
  expect(observers.reports).toHaveLength(1);
};

describe("a full refund that is the first thing heard of an order", () => {
  it("marks the order, makes no account and is reported once over five messages", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    refundInvoice(opened.invoice, stand.clock.now());

    for (let message = 0; message < 5; message++) {
      stand.clock.advance(MS_PER_MINUTE);
      await stand.webhook.receive(
        stand.payment.tell(opened.invoice, { told: { modifiedAt: stand.clock.now() } }),
      );
    }

    await expectRefundedFirst(stand, opened);
  });

  it("marks the order when it is read by the question of the secret", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    refundInvoice(opened.invoice, stand.clock.now());
    await stand.orders.askBank(opened.secret);

    await expectRefundedFirst(stand, opened);
  });

  it("is not undone by the message of the payment that comes after it", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);
    const paidAt = stand.clock.now();

    refundInvoice(opened.invoice, stand.clock.now());
    await tellOrder(stand, opened);
    await Promise.allSettled([
      stand.webhook.receive(
        stand.payment.tell(opened.invoice, {
          told: { status: "SUCCEEDED", modifiedAt: paidAt, returnedCents: 0 },
        }),
      ),
    ]);

    await expectRefundedFirst(stand, opened);
  });
});

const readWhatIsLeft = async (stand: OrderStand, userId: string, purchaseId: string) => {
  const subscription = await readSubscriptionTo(userId, stand.onSale);
  const { stage, kind } = await readPurchase(purchaseId);

  return {
    purchase: { stage, kind },
    subscription: {
      status: subscription?.status,
      autoRenew: subscription?.autoRenew,
      currentPeriodStart: subscription?.currentPeriodStart,
      currentPeriodEnd: subscription?.currentPeriodEnd,
      canceledAt: subscription?.canceledAt,
      endedAt: subscription?.endedAt,
      hasCard: typeof subscription?.cardToken === "string",
    },
    transactions: (await listTransactions(userId)).map(
      ({ kind: moneyKind, status, amountCents, periodStart, periodEnd, paidAt }) => ({
        moneyKind,
        status,
        amountCents,
        periodStart,
        periodEnd,
        paidAt,
      }),
    ),
    plans: (await listLiveEnrollments(userId)).map(({ planId }) => planId),
  };
};

describe("a partial refund that is the first thing heard of an order", () => {
  it("makes the account, the purchase, the payment and the refund, as for an athlete's purchase of today", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);
    const ofAthlete = await createInvoicedPurchase(stand);

    for (const invoice of [opened.invoice, ofAthlete.invoice]) {
      refundInvoice(invoice, stand.clock.now(), PART_CENTS);
      invoice.facts = { ...invoice.facts, createdAt: stand.clock.now() };
      await stand.webhook.receive(stand.payment.tell(invoice));
    }

    const account = await readAccount(opened.email);
    const left = await readWhatIsLeft(stand, account.id, opened.order.id);

    expect(left.transactions).toMatchObject([
      { moneyKind: "ONE_OFF", amountCents: stand.onSale.price.amountCents },
      { moneyKind: "REFUND", amountCents: PART_CENTS },
    ]);
    expect(left).toEqual(await readWhatIsLeft(stand, stand.buyer.id, ofAthlete.purchase.id));
  });
});

const REFUNDS: [name: string, returnedCents: number | undefined][] = [
  ["partial", PART_CENTS],
  ["full", undefined],
];

describe("a refund after an order became a purchase", () => {
  it.each(REFUNDS)(
    "does what it does to an athlete's purchase of today: a %s one",
    async (_name, returnedCents) => {
      const stand = await createOrderStand(ids);
      const ofStranger = await buyAsStranger(stand);
      const ofAthlete = await createInvoicedPurchase(stand);

      ofAthlete.invoice.status = ofStranger.invoice.status;
      ofAthlete.invoice.facts = { ...ofStranger.invoice.facts };
      await stand.webhook.receive(stand.payment.tell(ofAthlete.invoice));
      stand.clock.advance(MS_PER_HOUR);

      for (const invoice of [ofStranger.invoice, ofAthlete.invoice]) {
        refundInvoice(invoice, stand.clock.now(), returnedCents);
        await stand.webhook.receive(stand.payment.tell(invoice));
      }

      const { account, order } = ofStranger;
      const left = await readWhatIsLeft(stand, account.id, order.id);

      expect(left.transactions).toMatchObject([
        { moneyKind: "ONE_OFF" },
        { moneyKind: "REFUND", amountCents: returnedCents ?? stand.onSale.price.amountCents },
      ]);
      expect(left).toEqual(await readWhatIsLeft(stand, stand.buyer.id, ofAthlete.purchase.id));
    },
  );
});
