import { afterAll, describe, expect, it } from "vitest";

import type { PurchaseState, SignedWebhook } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { payInvoice, refundInvoice } from "../../test/fake-payment";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listLiveEnrollments,
  listTransactions,
  PAID_AT,
  PAID_PERIOD_END,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_MINUTE,
  type PurchaseStand,
} from "../../test/purchase-stand";

const REFUNDED_AT = new Date(PAID_AT.getTime() + MS_PER_DAY);
const RECEIVED_AT = new Date(REFUNDED_AT.getTime() + MS_PER_MINUTE);

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

type MessageName = "created" | "processing" | "success" | "reversed";

const TOLD: Record<MessageName, (amountCents: number) => Partial<PurchaseState>> = {
  created: () => ({ status: "AWAITING_PAYMENT", returnedCents: null }),
  processing: () => ({ status: "PROCESSING", modifiedAt: PAID_AT, returnedCents: null }),
  success: () => ({ status: "SUCCEEDED", modifiedAt: PAID_AT, returnedCents: 0 }),
  reversed: (amountCents) => ({
    status: "REFUNDED",
    modifiedAt: REFUNDED_AT,
    returnedCents: amountCents,
  }),
};

const ordersOf = (names: MessageName[]): MessageName[][] =>
  names.length < 2
    ? [names]
    : names.flatMap((first) =>
        ordersOf(names.filter((name) => name !== first)).map((rest) => [first, ...rest]),
      );

const named = (orders: MessageName[][]): [name: string, order: MessageName[]][] =>
  orders.map((order) => [order.join(", "), order]);

const createStand = async (): Promise<{ stand: PurchaseStand; paid: InvoicedPurchase }> => {
  const stand = await createPurchaseStand(ids);

  return { stand, paid: await createInvoicedPurchase(stand) };
};

const messageOf = (
  { payment }: PurchaseStand,
  { invoice }: InvoicedPurchase,
  name: MessageName,
): SignedWebhook => payment.tell(invoice, { told: TOLD[name](invoice.input.amountCents) });

const readResult = async ({ buyer, onSale }: PurchaseStand) => {
  const subscription = await readSubscriptionTo(buyer.id, onSale);
  const transactions = await listTransactions(buyer.id);

  return {
    access: subscription && {
      status: subscription.status,
      autoRenew: subscription.autoRenew,
      currentPeriodEnd: subscription.currentPeriodEnd,
    },
    payments: transactions
      .filter(({ kind }) => kind !== "REFUND")
      .map(({ amountCents, periodEnd }) => ({ amountCents, periodEnd })),
    refunds: transactions
      .filter(({ kind }) => kind === "REFUND")
      .map(({ amountCents }) => amountCents),
    plans: (await listLiveEnrollments(buyer.id)).map(({ planId }) => planId),
  };
};

const grantedOnce = ({ onSale }: PurchaseStand) => ({
  access: { status: "ACTIVE", autoRenew: false, currentPeriodEnd: PAID_PERIOD_END },
  payments: [{ amountCents: onSale.price.amountCents, periodEnd: PAID_PERIOD_END }],
  refunds: [],
  plans: onSale.plans.map(({ id }) => id),
});

const boughtNothing = ({ onSale }: PurchaseStand) => ({
  access: null,
  payments: [{ amountCents: onSale.price.amountCents, periodEnd: null }],
  refunds: [onSale.price.amountCents],
  plans: [],
});

describe("the messages of a paid invoice, each told twice", () => {
  it.each(named(ordersOf(["created", "processing", "success"])))(
    "grant one period in the order %s",
    async (_name, order) => {
      const { stand, paid } = await createStand();

      payInvoice(paid.invoice, PAID_AT);
      stand.clock.set(RECEIVED_AT);

      for (const name of [...order, ...order]) {
        await stand.webhook.receive(messageOf(stand, paid, name));
      }

      expect(await readResult(stand)).toEqual(grantedOnce(stand));
    },
  );
});

describe("the messages of an invoice that came back in full, each told twice", () => {
  it.each(named(ordersOf(["created", "processing", "success", "reversed"])))(
    "grant nothing in the order %s",
    async (_name, order) => {
      const { stand, paid } = await createStand();

      refundInvoice(paid.invoice, REFUNDED_AT);
      stand.clock.set(RECEIVED_AT);

      for (const name of [...order, ...order]) {
        await stand.webhook.receive(messageOf(stand, paid, name));
      }

      expect(await readResult(stand)).toEqual(boughtNothing(stand));
    },
  );

  it("grant nothing when success and reversed come at once", async () => {
    const { stand, paid } = await createStand();

    refundInvoice(paid.invoice, REFUNDED_AT);
    stand.clock.set(RECEIVED_AT);
    await Promise.all(
      (["success", "reversed"] as const).map((name) =>
        stand.webhook.receive(messageOf(stand, paid, name)),
      ),
    );

    expect(await readResult(stand)).toEqual(boughtNothing(stand));
  });
});

describe("the messages of a payment that was applied and then came back", () => {
  it("leave the access closed when the earlier ones are told again", async () => {
    const { stand, paid } = await createStand();

    payInvoice(paid.invoice, PAID_AT);
    stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));
    await stand.webhook.receive(messageOf(stand, paid, "success"));
    refundInvoice(paid.invoice, REFUNDED_AT);
    stand.clock.set(RECEIVED_AT);
    await stand.webhook.receive(messageOf(stand, paid, "reversed"));

    const afterTheRefund = await readResult(stand);

    for (const name of ["success", "processing", "created", "reversed"] as const) {
      await stand.webhook.receive(messageOf(stand, paid, name));
    }

    expect(afterTheRefund).toMatchObject({
      access: { status: "EXPIRED", autoRenew: false, currentPeriodEnd: RECEIVED_AT },
      payments: [{ periodEnd: PAID_PERIOD_END }],
      refunds: [paid.purchase.amountCents],
    });
    expect(await readResult(stand)).toEqual(afterTheRefund);
  });
});

describe("one message", () => {
  it.each([1, 3, 10])("delivered %i times at once grants one period", async (deliveries) => {
    const { stand, paid } = await createStand();

    payInvoice(paid.invoice, PAID_AT);
    stand.clock.set(RECEIVED_AT);

    const message = messageOf(stand, paid, "success");

    await Promise.all(Array.from({ length: deliveries }, () => stand.webhook.receive(message)));

    expect(await readResult(stand)).toEqual(grantedOnce(stand));
  });

  it("delivered three times one after another grants one period", async () => {
    const { stand, paid } = await createStand();

    payInvoice(paid.invoice, PAID_AT);
    stand.clock.set(RECEIVED_AT);

    for (let delivery = 0; delivery < 3; delivery++) {
      await stand.webhook.receive(messageOf(stand, paid, "success"));
    }

    expect(await readResult(stand)).toEqual(grantedOnce(stand));
  });
});
