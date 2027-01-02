import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { DECLINED_BY_BANK } from "../../test/billing-run-fixtures";
import { failInvoice, payInvoice, refundInvoice } from "../../test/fake-payment";
import {
  changeOrder,
  cleanupOrderFixtures,
  createOrderStand,
  findAccount,
  listEventsOfOrder,
  listPurchasesFor,
  type OrderStand,
  readAccount,
  readOrder,
} from "../../test/order-fixtures";
import { type OpenedOrder, openOrder, payPage } from "../../test/order-flows";
import { listTransactions } from "../../test/payment-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND, PURCHASE_NOW } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

import { settlePayment } from "./payment-settlement";

const PAST_THE_HOUR = after(PURCHASE_NOW, MS_PER_HOUR + 30 * MS_PER_SECOND);

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const settleByRead = ({ payment, clock }: OrderStand, { order, invoice }: OpenedOrder) =>
  settlePayment(
    { payment: payment.port, now: clock.now },
    {
      purchaseId: order.id,
      providerRef: invoice.providerRef,
      toldStatus: null,
      toldReturnedCents: 0,
    },
  );

describe("an order whose status is read", () => {
  it("keeps the code of a decline while its page lives, and forgets it when a new try begins", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    failInvoice(opened.invoice, stand.clock.now(), DECLINED_BY_BANK);
    expect(await settleByRead(stand, opened)).toBe("NOTHING_DUE");
    expect(await readOrder(opened.order.id)).toMatchObject({
      stage: "OPEN",
      failureCode: DECLINED_BY_BANK,
    });

    opened.invoice.status = "PROCESSING";
    await settleByRead(stand, opened);
    expect(await readOrder(opened.order.id)).toMatchObject({ stage: "OPEN", failureCode: null });
  });

  it("notes a decline that the bank gave no code for", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    failInvoice(opened.invoice, stand.clock.now(), DECLINED_BY_BANK);
    opened.invoice.facts = { ...opened.invoice.facts, failureCode: null };
    await settleByRead(stand, opened);

    expect(await readOrder(opened.order.id)).toMatchObject({
      stage: "OPEN",
      failureCode: "NO_CODE",
    });
  });

  it.each([
    ["it is still open", {}],
    ["no end was found for it", { stage: "UNCONFIRMED", failureCode: "NO_END" } as const],
  ])("is closed by a decline past its hour when %s", async (_name, left) => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    await changeOrder(opened.order.id, left);
    failInvoice(opened.invoice, stand.clock.now(), DECLINED_BY_BANK);
    stand.clock.set(PAST_THE_HOUR);

    expect(await settleByRead(stand, opened)).toBe("CLOSED");
    expect(await readOrder(opened.order.id)).toMatchObject({ stage: "CLOSED" });
    expect(observers.linesOf("billing.order.closed")).toHaveLength(1);
  });

  it("is left to a person when the amount is another, once over two reads", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    payInvoice(opened.invoice, stand.clock.now());
    opened.invoice.facts = { ...opened.invoice.facts, amountCents: 1 };

    expect(await settleByRead(stand, opened)).toBe("INVOICE_MISMATCH");
    expect(await settleByRead(stand, opened)).toBe("INVOICE_MISMATCH");
    expect(await readOrder(opened.order.id)).toMatchObject({
      stage: "UNCONFIRMED",
      failureCode: "MISMATCH",
    });
    expect(observers.linesOf("billing.webhook.mismatch")).toHaveLength(1);
  });

  it("is refunded without an account when all of its money is back already", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    refundInvoice(opened.invoice, stand.clock.now());

    expect(await settleByRead(stand, opened)).toBe("REFUNDED");
    expect(await settleByRead(stand, opened)).toBe("REFUNDED");
    expect(await findAccount(opened.email)).toBeNull();
    expect(await listPurchasesFor(stand)).toEqual([]);
    expect(observers.linesOf("billing.order.refunded_first")).toHaveLength(1);
  });

  it("becomes a purchase and finishes the message that was lost", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    payPage(stand, opened);
    await loseMessage(stand, opened.invoice);
    stand.clock.advance(MS_PER_MINUTE);

    expect(await settleByRead(stand, opened)).toBe("APPLIED");

    const account = await readAccount(opened.email);

    expect(await listTransactions(account.id)).toHaveLength(1);
    expect(await listEventsOfOrder(opened.order.id)).toMatchObject([
      { purchaseId: opened.order.id, processedAt: expect.any(Date), error: null },
    ]);
  });
});
