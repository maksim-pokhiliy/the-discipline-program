import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { errorOfReply, runOf } from "../../test/billing-run-fixtures";
import { payInvoice, refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  changeOrder,
  cleanupOrderFixtures,
  createOrderStand,
  listEventsOfOrder,
  type OrderStand,
  readOrder,
} from "../../test/order-fixtures";
import { buyAsStranger, createCrowdOfOrders, type CrowdOrder } from "../../test/order-flows";
import { listTransactions } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

const ids = createBillingFixtureIds();
const DAY_PAST_THE_HOUR_MS = MS_PER_DAY + 2 * MS_PER_HOUR;

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const createAged = async (stand: OrderStand, agesMs: number[]): Promise<CrowdOrder[]> => {
  const orders = await createCrowdOfOrders(
    stand,
    agesMs.map((ageMs) => after(stand.clock.now(), -ageMs)),
  );

  for (const { invoice } of orders) {
    invoice.status = "EXPIRED";
  }

  return orders;
};

const stagesOf = async (orders: CrowdOrder[]): Promise<string[]> =>
  (await Promise.all(orders.map(({ id }) => readOrder(id)))).map(({ stage }) => stage);

const failFirstQuestion = ({ payment }: OrderStand, error: Error): void => {
  payment.hooks.beforeFetch = async (_invoice, index) => {
    if (index === 0) {
      throw error;
    }
  };
};

describe("a message of money that names a paid order and no purchase", () => {
  it("gets the id of the purchase and is worked off with it in the same run", async () => {
    const stand = await createOrderStand(ids);
    const { order, invoice, account } = await buyAsStranger(stand);

    refundInvoice(invoice, after(stand.clock.now(), MS_PER_MINUTE));
    stand.clock.advance(2 * MS_PER_MINUTE);
    await loseMessage(stand, invoice);
    await cleanupRaw.billingWebhookEvent.updateMany({
      where: { purchaseId: order.id },
      data: { purchaseId: null, orderId: order.id },
    });

    const report = await runOf(stand);

    expect(report.questions).toMatchObject({ done: 1, failed: 0 });
    expect(report.orders).toEqual({ done: 0, failed: 0, stoppedBy: null });
    expect((await listTransactions(account.id)).map(({ kind }) => kind)).toContain("REFUND");

    const events = await listEventsOfOrder(order.id);

    expect(events.filter(({ processedAt }) => processedAt === null)).toEqual([]);
    expect(events.map(({ purchaseId }) => purchaseId)).toContain(order.id);
  });
});

type Unsettled = [name: string, data: Parameters<typeof changeOrder>[1]];

const DOUBTED: Unsettled[] = [
  ["closed", { stage: "CLOSED" }],
  ["mismatched", { stage: "UNCONFIRMED", failureCode: "MISMATCH" }],
  ["without an end for more than 30 days", { stage: "UNCONFIRMED", failureCode: "NO_END" }],
  ["claimed without an invoice", { stage: "CLAIMED", providerRef: null }],
];

describe("an unfinished message of money about an order that is not paid", () => {
  it.each(DOUBTED)("brings the buyer what he paid for: %s", async (_name, data) => {
    const stand = await createOrderStand(ids);
    const [order] = await createAged(stand, [40 * MS_PER_DAY]);

    if (order === undefined) {
      throw new Error("no order was created");
    }

    payInvoice(order.invoice, stand.clock.now());
    await loseMessage(stand, order.invoice);
    await changeOrder(order.id, { ...data, checkedAt: stand.clock.now() });

    expect((await runOf(stand)).orders).toEqual({ done: 1, failed: 0, stoppedBy: null });
    expect(await readOrder(order.id)).toMatchObject({
      stage: "PAID",
      purchaseId: order.id,
      providerRef: order.invoice.providerRef,
    });
    expect(await listEventsOfOrder(order.id)).toMatchObject([{ processedAt: expect.any(Date) }]);
  });

  it("ends the doubt about a refunded one, which stays refunded", async () => {
    const stand = await createOrderStand(ids);
    const [order] = await createAged(stand, [2 * MS_PER_HOUR]);

    if (order === undefined) {
      throw new Error("no order was created");
    }

    refundInvoice(order.invoice, stand.clock.now());
    await loseMessage(stand, order.invoice);
    await changeOrder(order.id, { stage: "REFUNDED" });

    expect((await runOf(stand)).orders).toEqual({ done: 1, failed: 0, stoppedBy: null });
    expect(await readOrder(order.id)).toMatchObject({ stage: "REFUNDED", purchaseId: null });
    expect(await listEventsOfOrder(order.id)).toMatchObject([{ processedAt: expect.any(Date) }]);
  });
});

describe("a question about an order that monobank does not answer", () => {
  it("ends the list of this run and is told once for the run", async () => {
    const stand = await createOrderStand(ids);
    const orders = await createAged(stand, [3 * MS_PER_HOUR, 2 * MS_PER_HOUR]);

    failFirstQuestion(stand, new TimeoutError("monobank did not answer in time"));

    expect((await runOf(stand)).orders).toEqual({ done: 0, failed: 1, stoppedBy: "OUTAGE" });
    expect(await stagesOf(orders)).toEqual(["OPEN", "OPEN"]);
    expect(observers.linesOf("billing.run.provider_unavailable")).toHaveLength(1);
  });

  it("does not hold back the others when its hour is over for a day", async () => {
    const stand = await createOrderStand(ids);
    const orders = await createAged(stand, [DAY_PAST_THE_HOUR_MS, 2 * MS_PER_HOUR]);

    failFirstQuestion(stand, new TimeoutError("monobank did not answer in time"));

    expect((await runOf(stand)).orders).toEqual({ done: 1, failed: 1, stoppedBy: null });
    expect(await stagesOf(orders)).toEqual(["OPEN", "CLOSED"]);
  });

  it("is left to a person when monobank refuses it a day after its hour", async () => {
    const stand = await createOrderStand(ids);
    const [order] = await createAged(stand, [DAY_PAST_THE_HOUR_MS]);

    failFirstQuestion(stand, await errorOfReply(400));

    expect((await runOf(stand)).orders).toEqual({ done: 1, failed: 0, stoppedBy: null });
    expect(await readOrder(order?.id ?? "")).toMatchObject({
      stage: "UNCONFIRMED",
      failureCode: "NO_END",
    });
  });
});

describe("the list of orders", () => {
  it("says that more wait when it is full", async () => {
    const stand = await createOrderStand(ids);

    await createAged(
      stand,
      Array.from({ length: 51 }, (_, place) => 20 * MS_PER_HOUR - place * MS_PER_MINUTE),
    );

    expect((await runOf(stand)).orders).toEqual({ done: 50, failed: 0, stoppedBy: "LIMIT" });
    expect((await runOf(stand)).orders).toEqual({ done: 1, failed: 0, stoppedBy: null });
  });

  it("asks about pages past their hour before pages without an end", async () => {
    const stand = await createOrderStand(ids);
    const [withoutEnd, open] = await createAged(stand, [3 * MS_PER_DAY, 2 * MS_PER_HOUR]);

    await changeOrder(withoutEnd?.id ?? "", { stage: "UNCONFIRMED", failureCode: "NO_END" });
    await runOf(stand);

    expect(
      stand.payment.calls
        .filter(({ method }) => method === "fetchPurchase")
        .map(({ subject }) => subject),
    ).toEqual([open?.invoice.providerRef, withoutEnd?.invoice.providerRef]);
  });
});
