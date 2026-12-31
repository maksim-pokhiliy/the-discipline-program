import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { runOf } from "../../test/billing-run-fixtures";
import { holdTransaction } from "../../test/concurrency";
import { createFakeEmail } from "../../test/fake-email";
import { refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createOrderStand,
  findAccount,
  fourWeeksAfter,
  listLinksOf,
  listPurchasesFor,
  newEmail,
  type OrderStand,
  readAccount,
  readOrder,
} from "../../test/order-fixtures";
import {
  meetAfterReading,
  meetAtBank,
  type OpenedOrder,
  openOrder,
  payPage,
  queueBehind,
  tellOrder,
} from "../../test/order-flows";
import { listOwedEmails } from "../../test/owed-email-reads";
import {
  listCoachesOf,
  listLiveEnrollments,
  listTransactions,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import { MS_PER_HOUR } from "../../test/purchase-stand";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const expectOneOfEach = async (stand: OrderStand, opened: OpenedOrder): Promise<void> => {
  const { order, email } = opened;
  const account = await readAccount(email);

  expect(await listPurchasesFor(stand)).toMatchObject([
    { id: order.id, userId: account.id, stage: "PAID" },
  ]);
  expect(await listTransactions(account.id)).toHaveLength(1);
  expect(await readSubscriptionTo(account.id, stand.onSale)).toMatchObject({
    currentPeriodEnd: fourWeeksAfter(opened.invoice.facts?.modifiedAt ?? stand.clock.now()),
  });
  expect(await listLiveEnrollments(account.id)).toHaveLength(1);
  expect(await listCoachesOf(account.id)).toHaveLength(1);
  expect(await listOwedEmails(account.id)).toMatchObject([{ eventKey: `active:${order.id}` }]);
  expect(await listLinksOf(account.id)).toHaveLength(1);
  expect(await readOrder(order.id)).toMatchObject({
    stage: "PAID",
    purchaseId: order.id,
    isAccountOpened: true,
  });
};

describe("one payment told more than once", () => {
  it("by two messages, the hourly run and the question of the secret at the same time gives one of each", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    payPage(stand, opened);
    stand.clock.advance(2 * MS_PER_HOUR);
    meetAtBank(stand, 4);

    await Promise.allSettled([
      tellOrder(stand, opened),
      tellOrder(stand, opened),
      runOf(stand),
      stand.orders.askBank(opened.secret),
    ]);

    await expectOneOfEach(stand, opened);
  });

  it("by a message beside the hourly run gives one of each", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    payPage(stand, opened);
    stand.clock.advance(2 * MS_PER_HOUR);
    meetAtBank(stand, 2);

    await Promise.allSettled([runOf(stand), tellOrder(stand, opened)]);

    await expectOneOfEach(stand, opened);
  });

  it("one after another gives one of each, and one letter leaves", async () => {
    const stand = await createOrderStand(ids);
    const mail = createFakeEmail();
    const opened = await openOrder(stand);

    payPage(stand, opened);
    stand.clock.advance(2 * MS_PER_HOUR);

    await stand.orders.askBank(opened.secret);
    await expectOneOfEach(stand, opened);

    await tellOrder(stand, opened);
    await runOf(stand, mail);
    await tellOrder(stand, opened);
    await runOf(stand, mail);

    await expectOneOfEach(stand, opened);
    expect(mail.sent.map(({ to }) => to.email)).toEqual([opened.email]);
  });
});

describe("two orders of one address", () => {
  it("paid at the same time give one account, two payments, two periods in a row and two letters", async () => {
    const stand = await createOrderStand(ids);
    const email = newEmail();
    const orders = [await openOrder(stand, { email }), await openOrder(stand, { email })];

    for (const opened of orders) {
      payPage(stand, opened);
    }

    meetAtBank(stand, 2);

    await Promise.all(orders.map((opened) => tellOrder(stand, opened)));

    const account = await readAccount(email);
    const firstEnd = fourWeeksAfter(stand.clock.now());
    const orderIds = orders.map(({ order }) => order.id).sort();
    const purchases = await listPurchasesFor(stand);
    const periods = (await listTransactions(account.id))
      .map(({ periodStart, periodEnd }) => [periodStart, periodEnd])
      .sort(([one], [other]) => Number(one) - Number(other));

    expect(periods).toEqual([
      [stand.clock.now(), firstEnd],
      [firstEnd, fourWeeksAfter(firstEnd)],
    ]);
    expect(purchases.map(({ id }) => id).sort()).toEqual(orderIds);
    expect(purchases.map(({ userId }) => userId)).toEqual([account.id, account.id]);
    expect(await readSubscriptionTo(account.id, stand.onSale)).toMatchObject({
      currentPeriodEnd: fourWeeksAfter(firstEnd),
    });
    expect((await listOwedEmails(account.id)).map(({ eventKey }) => eventKey).sort()).toEqual(
      orderIds.map((id) => `active:${id}`),
    );

    const opening = (await Promise.all(orderIds.map(readOrder))).filter(
      ({ isAccountOpened }) => isAccountOpened,
    );

    expect(opening).toHaveLength(1);
  });
});

describe("a payment beside a coach's invitation of its address", () => {
  it("lands on the account the invitation makes, when that is written first", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);
    const { email, order } = opened;

    payPage(stand, opened);

    const invitation = await holdTransaction((tx) =>
      tx.user.create({ data: { email, name: "The Invited Name", role: "ATHLETE" } }),
    );
    const [told] = await queueBehind(invitation, [() => tellOrder(stand, opened)]);
    const account = await readAccount(email);

    expect(told?.status).toBe("fulfilled");
    expect(account.name).toBe("The Invited Name");
    expect(await listPurchasesFor(stand)).toMatchObject([
      { id: order.id, userId: account.id, stage: "PAID" },
    ]);
    expect(await listTransactions(account.id)).toHaveLength(1);
    expect(await readOrder(order.id)).toMatchObject({ stage: "PAID", isAccountOpened: false });
  });
});

describe("a full refund told beside the payment", () => {
  it("ends in a refunded order without an account or in a purchase that is refunded, and in nothing else", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);
    const { invoice, order, email } = opened;

    payPage(stand, opened);

    meetAfterReading(stand, 2);

    const paying = tellOrder(stand, opened);

    await vi.waitUntil(() => stand.payment.countCalls("fetchPurchase") > 0);
    refundInvoice(invoice, stand.clock.now());
    await Promise.allSettled([paying, tellOrder(stand, opened)]);
    await Promise.allSettled([tellOrder(stand, opened)]);

    const account = await findAccount(email);
    const { stage } = await readOrder(order.id);
    const transactions = account === null ? [] : await listTransactions(account.id);

    expect({
      stage,
      hasAccount: account !== null,
      purchases: (await listPurchasesFor(stand)).length,
      kinds: transactions.map(({ kind }) => kind).sort(),
    }).toEqual(
      stage === "REFUNDED"
        ? { stage: "REFUNDED", hasAccount: false, purchases: 0, kinds: [] }
        : { stage: "PAID", hasAccount: true, purchases: 1, kinds: ["ONE_OFF", "REFUND"] },
    );
    expect(await stand.orders.readStatus(opened.secret)).toMatchObject({ state: "NOT_PAID" });
  });

  it("leaves no payment behind when the refund is written while the message of the payment waits", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);
    const { order, email } = opened;

    payPage(stand, opened);

    const held = await holdTransaction(
      (tx) =>
        tx.$executeRaw`UPDATE "app_purchase_orders" SET "stage" = 'REFUNDED' WHERE "id" = ${order.id}`,
    );
    const [told] = await queueBehind(held, [() => tellOrder(stand, opened)]);

    expect(told?.status).toBe("rejected");
    expect(await findAccount(email)).toBeNull();
    expect(await cleanupRaw.purchase.findMany({ where: { id: order.id } })).toEqual([]);
    expect(await readOrder(order.id)).toMatchObject({ stage: "REFUNDED" });
  });
});
