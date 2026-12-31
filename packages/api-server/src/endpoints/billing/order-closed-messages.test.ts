import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { failInvoice, type LedgerInvoice, payInvoice } from "../../test/fake-payment";
import {
  cleanupOrderFixtures,
  createOrderStand,
  listEventsOfOrder,
  type OrderStand,
  readOrder,
} from "../../test/order-fixtures";
import { openOrder } from "../../test/order-flows";
import { MS_PER_HOUR } from "../../test/purchase-stand";
import { loseMessage } from "../../test/unfinished-messages";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const LOST: [name: string, end: (invoice: LedgerInvoice, at: Date) => void, unfinished: number][] =
  [
    ["finishes a lost decline", failInvoice, 0],
    ["leaves a lost payment to be asked about", payInvoice, 1],
  ];

const countUnfinished = async (orderId: string): Promise<number> =>
  (await listEventsOfOrder(orderId)).filter(({ processedAt }) => processedAt === null).length;

const tellExpired = ({ payment, webhook }: OrderStand, reference: string): Promise<void> =>
  webhook.receive(payment.tell(payment.invoiceFor(reference), { told: { status: "EXPIRED" } }));

describe("a message that the page of an order is over", () => {
  it.each(LOST)("%s", async (_name, end, unfinished) => {
    const stand = await createOrderStand(ids);
    const { order, invoice } = await openOrder(stand);

    stand.clock.advance(2 * MS_PER_HOUR);
    end(invoice, stand.clock.now());
    await loseMessage(stand, invoice);

    expect(await countUnfinished(order.id)).toBe(1);

    await tellExpired(stand, order.id);

    expect(await readOrder(order.id)).toMatchObject({ stage: "CLOSED" });
    expect(await countUnfinished(order.id)).toBe(unfinished);
  });
});
