import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { runOf } from "../../test/billing-run-fixtures";
import { refundInvoice } from "../../test/fake-payment";
import {
  changeOrder,
  cleanupOrderFixtures,
  createOrderStand,
  findAccount,
  listEventsOfOrder,
  listPurchasesFor,
  type OrderStand,
  readOrder,
} from "../../test/order-fixtures";
import { createCrowdOfOrders, type OpenedOrder, openOrder, payPage } from "../../test/order-flows";
import { MS_PER_HOUR } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

type OrderChange = Parameters<typeof changeOrder>[1];

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const payWithoutSettling = async (stand: OrderStand, change: OrderChange): Promise<OpenedOrder> => {
  const opened = await openOrder(stand);

  payPage(stand, opened);
  await loseMessage(stand, opened.invoice);
  await changeOrder(opened.order.id, change);
  stand.payment.calls.length = 0;

  return opened;
};

const askedRefsOf = ({ payment }: OrderStand): string[] =>
  payment.calls.filter(({ method }) => method === "fetchPurchase").map(({ subject }) => subject);

const PAID_AFTER_ALL: [name: string, change: OrderChange][] = [
  ["a closed one", { stage: "CLOSED" }],
  ["a mismatched one", { stage: "UNCONFIRMED", failureCode: "MISMATCH" }],
  ["a claim that never got the id of its invoice", { stage: "CLAIMED", providerRef: null }],
];

describe("the hourly run and an order within its hour whose message of a payment is unfinished", () => {
  it.each(PAID_AFTER_ALL)("makes it a purchase: %s", async (_name, change) => {
    const stand = await createOrderStand(ids);
    const { order, invoice, email } = await payWithoutSettling(stand, change);

    await runOf(stand);

    expect(askedRefsOf(stand)).toEqual([invoice.providerRef]);
    expect(await readOrder(order.id)).toMatchObject({ stage: "PAID", purchaseId: order.id });

    const account = await findAccount(email);

    expect(account).toMatchObject({ role: "ATHLETE" });
    expect(await listPurchasesFor(stand)).toMatchObject([
      { id: order.id, userId: account?.id, stage: "PAID", providerRef: invoice.providerRef },
    ]);
    expect(await listEventsOfOrder(order.id)).toMatchObject([
      { purchaseId: order.id, processedAt: expect.any(Date) },
    ]);
  });

  it("asks about a refunded one and finishes its message, without an account", async () => {
    const stand = await createOrderStand(ids);
    const { order, invoice, email } = await payWithoutSettling(stand, { stage: "REFUNDED" });

    refundInvoice(invoice, stand.clock.now());
    await runOf(stand);

    expect(askedRefsOf(stand)).toEqual([invoice.providerRef]);
    expect(await listEventsOfOrder(order.id)).toMatchObject([{ processedAt: expect.any(Date) }]);
    expect(await readOrder(order.id)).toMatchObject({ stage: "REFUNDED", purchaseId: null });
    expect(await findAccount(email)).toBeNull();
    expect(await listPurchasesFor(stand)).toEqual([]);
  });

  it.each([...PAID_AFTER_ALL, ["a refunded one", { stage: "REFUNDED" }] as const])(
    "asks about it before an older order that is open: %s",
    async (_name, change) => {
      const stand = await createOrderStand(ids);
      const { invoice } = await payWithoutSettling(stand, change);
      const [older] = await createCrowdOfOrders(stand, [
        after(stand.clock.now(), -5 * MS_PER_HOUR),
      ]);

      await runOf(stand);

      expect(askedRefsOf(stand)).toEqual([invoice.providerRef, older?.invoice.providerRef]);
    },
  );
});
