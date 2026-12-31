import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Currency } from "@repo/contracts/common";
import { TimeoutError } from "@repo/errors";

import type { PurchaseStatus } from "../../infrastructure/payment/port";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { DECLINED_BY_BANK, failReads, runOf } from "../../test/billing-run-fixtures";
import { outcomeOf } from "../../test/concurrency";
import { failInvoice, type InvoiceFacts, payInvoice } from "../../test/fake-payment";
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
import { type OpenedOrder, openOrder, payOrder, payPage, tellOrder } from "../../test/order-flows";
import { MS_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND, PURCHASE_NOW } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

const MISMATCH = "billing.webhook.mismatch";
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

type Door = (stand: OrderStand, opened: OpenedOrder) => Promise<unknown>;

const byQuestion: Door = ({ orders }, { secret }) => orders.askBank(secret);

const DOORS: [name: string, settle: Door][] = [
  ["told by a message", tellOrder],
  ["read by the question of the secret", byQuestion],
];

const expectNoAccount = async (stand: OrderStand, { email }: OpenedOrder): Promise<void> => {
  expect(await findAccount(email)).toBeNull();
  expect(await listPurchasesFor(stand)).toEqual([]);
};

const UNPAID: PurchaseStatus[] = ["AWAITING_PAYMENT", "PROCESSING", "HELD"];
const UNPAID_CASES = UNPAID.flatMap((status) =>
  DOORS.map(([door, settle]) => ({ status, door, settle })),
);

describe("an order whose money has not arrived", () => {
  it.each(UNPAID_CASES)(
    "stays open without an account: $status, $door",
    async ({ status, settle }) => {
      const stand = await createOrderStand(ids);
      const opened = await openOrder(stand);

      opened.invoice.status = status;
      await settle(stand, opened);

      expect(await readOrder(opened.order.id)).toMatchObject({ stage: "OPEN", failureCode: null });
      await expectNoAccount(stand, opened);
    },
  );

  it.each(UNPAID)("has its message finished without an error: %s", async (status) => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    opened.invoice.status = status;
    await tellOrder(stand, opened);

    expect(await listEventsOfOrder(opened.order.id)).toMatchObject([
      { processedAt: expect.any(Date), error: null },
    ]);
  });
});

describe("a declined card within the page's hour", () => {
  it("writes nothing to the order when it is told by a message", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    failInvoice(opened.invoice, stand.clock.now(), DECLINED_BY_BANK);
    await tellOrder(stand, opened);

    expect(await readOrder(opened.order.id)).toEqual(opened.order);
    expect(await listEventsOfOrder(opened.order.id)).toMatchObject([
      { processedAt: expect.any(Date), error: null },
    ]);
  });

  it("is written with its code when it is read, and the page can still be paid", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    failInvoice(opened.invoice, stand.clock.now(), DECLINED_BY_BANK);
    await byQuestion(stand, opened);

    expect(await readOrder(opened.order.id)).toMatchObject({
      stage: "OPEN",
      failureCode: DECLINED_BY_BANK,
    });
    await expectNoAccount(stand, opened);

    await payOrder(stand, opened);

    expect(await readOrder(opened.order.id)).toMatchObject({ stage: "PAID" });
  });

  it.each(UNPAID)("is forgotten when a later read says %s", async (status) => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    failInvoice(opened.invoice, stand.clock.now(), DECLINED_BY_BANK);
    await byQuestion(stand, opened);
    opened.invoice.status = status;
    opened.invoice.facts = { ...opened.invoice.facts, failureCode: null };
    stand.clock.advance(MS_PER_MINUTE);
    await byQuestion(stand, opened);

    expect(await readOrder(opened.order.id)).toMatchObject({ stage: "OPEN", failureCode: null });
  });
});

describe("a page that ended unpaid", () => {
  it.each(DOORS)("closes the order when it has expired: %s", async (_name, settle) => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    opened.invoice.status = "EXPIRED";
    await settle(stand, opened);

    expect(await readOrder(opened.order.id)).toMatchObject({ stage: "CLOSED" });
    await expectNoAccount(stand, opened);
  });

  it.each(DOORS)(
    "closes the order when it was declined, 30 seconds after its hour: %s",
    async (_name, settle) => {
      const stand = await createOrderStand(ids);
      const opened = await openOrder(stand);

      failInvoice(opened.invoice, stand.clock.now(), DECLINED_BY_BANK);
      stand.clock.set(PAST_THE_HOUR);
      await settle(stand, opened);

      expect(await readOrder(opened.order.id)).toMatchObject({ stage: "CLOSED" });
      await expectNoAccount(stand, opened);
    },
  );
});

describe("a message that says paid", () => {
  it("is refused with 502 and stays unfinished while the status under our token does not say so", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);
    const { invoice, order } = opened;
    const message = stand.payment.tell(invoice, { told: { status: "SUCCEEDED" } });

    expect(await outcomeOf(stand.webhook.receive(message))).toMatchObject({
      kind: "refused",
      statusCode: 502,
    });
    expect(await readOrder(order.id)).toEqual(order);
    expect(await listEventsOfOrder(order.id)).toMatchObject([{ processedAt: null }]);
    await expectNoAccount(stand, opened);
  });
});

const OTHER_FACTS: [name: string, facts: InvoiceFacts][] = [
  ["another amount", { amountCents: 1 }],
  ["another currency", { currency: Currency.USD }],
  ["another reference", { reference: "another-reference" }],
];

const MISMATCHES = OTHER_FACTS.flatMap(([name, facts]) =>
  DOORS.map(([door]) => ({ name, facts, door, isMessage: door === "told by a message" })),
);

describe("a paid invoice that does not match its order", () => {
  it.each(MISMATCHES)(
    "leaves the order to a person, without an account and with one report: $name, $door",
    async ({ facts, isMessage }) => {
      const stand = await createOrderStand(ids);
      const opened = await openOrder(stand);
      const { invoice, order, secret } = opened;

      payPage(stand, opened);

      const tellAt = (modifiedAt: Date) =>
        stand.payment.tell(invoice, {
          told: { modifiedAt, reference: order.id, amountCents: order.amountCents },
        });
      const messages = [tellAt(stand.clock.now()), tellAt(after(stand.clock.now(), MS_PER_MINUTE))];

      invoice.facts = { ...invoice.facts, ...facts };

      for (const message of messages) {
        await (isMessage ? stand.webhook.receive(message) : stand.orders.askBank(secret));
        stand.clock.advance(MS_PER_MINUTE);
      }

      expect(await readOrder(order.id)).toMatchObject({
        stage: "UNCONFIRMED",
        failureCode: "MISMATCH",
      });
      await expectNoAccount(stand, opened);
      expect(observers.linesOf(MISMATCH)).toHaveLength(1);
      expect(observers.reports).toHaveLength(1);
    },
  );

  it("is reported and changes nothing when it is another invoice than the order's", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);
    const foreign = stand.payment.addInvoice(opened.invoice.input);

    payInvoice(foreign, stand.clock.now());
    await stand.webhook.receive(stand.payment.tell(foreign));

    expect(await readOrder(opened.order.id)).toEqual(opened.order);
    expect(observers.linesOf(MISMATCH)).toHaveLength(1);
    await expectNoAccount(stand, opened);
  });
});

type Left = Parameters<typeof changeOrder>[1];

const LEFT_AS: [name: string, left: Left][] = [
  ["closed", { stage: "CLOSED" }],
  ["without an end", { stage: "UNCONFIRMED", failureCode: "NO_END" }],
  ["mismatched", { stage: "UNCONFIRMED", failureCode: "MISMATCH" }],
  ["claimed, because the bank's answer was lost", { stage: "CLAIMED", providerRef: null }],
];

describe("an order that turns out to be paid after all", () => {
  it.each(LEFT_AS)("becomes a purchase: %s", async (_name, left) => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);
    const { order, email } = opened;

    await changeOrder(order.id, left);
    await payOrder(stand, opened);

    const account = await readAccount(email);

    expect(await listPurchasesFor(stand)).toMatchObject([
      { id: order.id, userId: account.id, stage: "PAID" },
    ]);
    expect(await readOrder(order.id)).toMatchObject({ stage: "PAID", purchaseId: order.id });
  });
});

describe("a message about an order", () => {
  it("gets the purchase when the order becomes one, and is finished", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    await payOrder(stand, opened);

    expect(await listEventsOfOrder(opened.order.id)).toMatchObject([
      { purchaseId: opened.order.id, processedAt: expect.any(Date), error: null },
    ]);
  });

  it("that was not settled stays unfinished after a day, and its repeat finds the order again", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);
    const { invoice, order } = opened;

    payPage(stand, opened);
    await loseMessage(stand, invoice);
    failReads(stand, new TimeoutError("monobank did not answer in time"));
    stand.clock.advance(25 * MS_PER_HOUR);
    await runOf(stand);

    expect(await listEventsOfOrder(order.id)).toMatchObject([{ processedAt: null }]);

    stand.payment.hooks.beforeFetch = undefined;
    await tellOrder(stand, opened);

    expect(await readOrder(order.id)).toMatchObject({ stage: "PAID" });
    expect(await listEventsOfOrder(order.id)).toMatchObject([
      { purchaseId: order.id, processedAt: expect.any(Date), error: null },
    ]);
  });
});
