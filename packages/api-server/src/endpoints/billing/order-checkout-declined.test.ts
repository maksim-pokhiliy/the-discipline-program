import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PurchaseStatus } from "../../infrastructure/payment/port";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { DECLINED_BY_BANK, runOf } from "../../test/billing-run-fixtures";
import { failInvoice } from "../../test/fake-payment";
import {
  cleanupOrderFixtures,
  createHolder,
  createOrderStand,
  type OrderStand,
  readOrder,
} from "../../test/order-fixtures";
import {
  BUYER_NAME,
  openCheckout,
  type OpenedCheckout,
  openOrder,
  payOrder,
  payPage,
  startAsHolder,
  tellOrder,
} from "../../test/order-flows";
import { endOfLifeOf, MS_PER_HOUR, MS_PER_MINUTE } from "../../test/purchase-stand";
import { readPurchase } from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

type Door = (stand: OrderStand, opened: OpenedCheckout) => Promise<unknown>;

const byQuestion: Door = ({ orders }, { secret }) => orders.askBank(secret);
const byRun: Door = (stand) => runOf(stand);

const openAsHolder = async () => {
  const stand = await createOrderStand(ids);
  const started = await startAsHolder(stand, await createHolder(ids), {
    autoRenew: true,
    locale: "uk",
  });

  return { stand, started, opened: await openCheckout(stand, started) };
};

const declineAndAsk = async () => {
  const { stand, started, opened } = await openAsHolder();

  failInvoice(opened.invoice, stand.clock.now(), DECLINED_BY_BANK);
  await byQuestion(stand, opened);

  return { stand, started, opened };
};

const setBankTo = ({ invoice }: OpenedCheckout, status: PurchaseStatus): void => {
  invoice.status = status;
  invoice.facts = { ...invoice.facts, failureCode: null };
};

const notPaidOf = ({ onSale: { product, price } }: OrderStand) => ({
  state: "NOT_PAID",
  locale: "uk",
  retry: {
    program: { productId: product.id, slug: product.slug, title: product.title },
    priceId: price.id,
    autoRenew: true,
    name: null,
    email: null,
  },
});

const CHECKING = { state: "CHECKING", locale: "uk" };

describe("a declined card of an account holder within the hour of his page", () => {
  it("is told with what the dialog needs once the return page's question has read it", async () => {
    const { stand, opened } = await declineAndAsk();

    expect(await stand.orders.readStatus(opened.secret)).toEqual(notPaidOf(stand));
  });

  it("is kept on the order, and his purchase stays as it was", async () => {
    const { opened } = await declineAndAsk();
    const { stage, failureCode, providerRef } = opened.purchase;

    expect(await readOrder(opened.orderId)).toMatchObject({ failureCode: DECLINED_BY_BANK });
    expect({ stage, failureCode }).toEqual({ stage: "OPEN", failureCode: null });
    expect(await readPurchase(opened.purchase.id)).toMatchObject({
      stage,
      failureCode,
      providerRef,
    });
  });

  it("is not told by a message, which asks the bank nothing, but by the next question", async () => {
    const { stand, opened } = await openAsHolder();

    failInvoice(opened.invoice, stand.clock.now(), DECLINED_BY_BANK);
    stand.payment.calls.length = 0;
    await tellOrder(stand, opened);

    expect(await stand.orders.readStatus(opened.secret)).toEqual(CHECKING);
    expect(stand.payment.calls).toEqual([]);
    expect(await readPurchase(opened.purchase.id)).toEqual(opened.purchase);

    await byQuestion(stand, opened);

    expect(await stand.orders.readStatus(opened.secret)).toEqual(notPaidOf(stand));
  });

  it("is told also when the bank names no code for it", async () => {
    const { stand, opened } = await openAsHolder();

    failInvoice(opened.invoice, stand.clock.now(), null);
    await byQuestion(stand, opened);

    expect(await stand.orders.readStatus(opened.secret)).toEqual(notPaidOf(stand));
    expect(await readOrder(opened.orderId)).toMatchObject({ failureCode: "NO_CODE" });
  });

  it("is not told by a late message over a payment that is under way", async () => {
    const { stand, opened } = await openAsHolder();

    setBankTo(opened, "PROCESSING");
    await stand.webhook.receive(
      stand.payment.tell(opened.invoice, {
        told: { status: "FAILED", failureCode: DECLINED_BY_BANK },
      }),
    );

    expect(await stand.orders.readStatus(opened.secret)).toEqual(CHECKING);
  });

  it.each(["PROCESSING", "HELD", "AWAITING_PAYMENT"] as const)(
    "is forgotten when a later question reads %s",
    async (status) => {
      const { stand, opened } = await declineAndAsk();

      expect(await stand.orders.readStatus(opened.secret)).toMatchObject({ state: "NOT_PAID" });

      setBankTo(opened, status);
      stand.clock.advance(MS_PER_MINUTE);
      await byQuestion(stand, opened);

      expect(await stand.orders.readStatus(opened.secret)).toEqual(CHECKING);
    },
  );

  it.each<[name: string, door: Door]>([
    ["a message", tellOrder],
    ["the question", byQuestion],
  ])("gives way to a payment on the same page, read by %s", async (_name, door) => {
    const { stand, opened } = await declineAndAsk();

    expect(await stand.orders.readStatus(opened.secret)).toMatchObject({ state: "NOT_PAID" });

    stand.clock.advance(MS_PER_MINUTE);
    setBankTo(opened, "AWAITING_PAYMENT");
    payPage(stand, opened);
    await door(stand, opened);

    expect(await stand.orders.readStatus(opened.secret)).toMatchObject({
      state: "RECEIVED",
      account: { hasPassword: true },
    });
    expect(await readPurchase(opened.purchase.id)).toMatchObject({ stage: "PAID" });
  });
});

describe("a declined card of a buyer without an account within the hour of his page", () => {
  it("is told also when the bank names no code for it, and the page can still be paid", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand, { autoRenew: true, locale: "uk" });

    failInvoice(opened.invoice, stand.clock.now(), null);
    await stand.orders.askBank(opened.secret);

    const { retry, ...answer } = notPaidOf(stand);

    expect(await stand.orders.readStatus(opened.secret)).toEqual({
      ...answer,
      retry: { ...retry, name: BUYER_NAME, email: opened.email },
    });
    expect(await readOrder(opened.order.id)).toMatchObject({
      stage: "OPEN",
      failureCode: "NO_CODE",
    });

    await payOrder(stand, opened);

    expect(await stand.orders.readStatus(opened.secret)).toMatchObject({ state: "RECEIVED" });
  });
});

describe("a declined card of an account holder after the hour of his page", () => {
  it.each<[name: string, door: Door]>([
    ["a message", tellOrder],
    ["the question", byQuestion],
    ["the hourly run", byRun],
  ])("is told once it is read by %s, and his purchase is closed as today", async (_name, door) => {
    const { stand, opened } = await openAsHolder();

    failInvoice(opened.invoice, stand.clock.now(), DECLINED_BY_BANK);
    stand.clock.set(endOfLifeOf(opened.purchase));
    await door(stand, opened);

    expect(await stand.orders.readStatus(opened.secret)).toEqual(notPaidOf(stand));
    expect(await readPurchase(opened.purchase.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: null,
    });
  });

  it("is forgotten when the hourly run reads a payment under way", async () => {
    const { stand, opened } = await declineAndAsk();

    expect(await stand.orders.readStatus(opened.secret)).toMatchObject({ state: "NOT_PAID" });

    setBankTo(opened, "PROCESSING");
    stand.clock.set(endOfLifeOf(opened.purchase));
    await byRun(stand, opened);

    expect(await stand.orders.readStatus(opened.secret)).toEqual(CHECKING);
    expect(await readPurchase(opened.purchase.id)).toMatchObject({ stage: "OPEN" });
  });
});

type Leave = (stand: OrderStand, opened: OpenedCheckout) => void;

describe("a new page of the same order after a decline", () => {
  it.each<[name: string, leave: Leave]>([
    ["at once", () => undefined],
    [
      "after the hour of the first",
      (stand, opened) => {
        setBankTo(opened, "EXPIRED");
        stand.clock.advance(MS_PER_HOUR + MS_PER_MINUTE);
      },
    ],
  ])("starts as one that is being checked: %s", async (_name, leave) => {
    const { stand, started, opened } = await declineAndAsk();

    expect(await stand.orders.readStatus(opened.secret)).toMatchObject({ state: "NOT_PAID" });

    leave(stand, opened);

    const next = await openCheckout(stand, started);

    expect(next.location).not.toBe(opened.location);
    expect(await stand.orders.readStatus(next.secret)).toEqual(CHECKING);
  });
});
