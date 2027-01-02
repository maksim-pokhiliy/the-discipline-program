import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { countCharges, payCharges, runOf } from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createOrderStand,
  findAccount,
  fourWeeksAfter,
  LINK_LIFE_MS,
  listLinksOf,
  listPurchasesFor,
  newEmail,
  type OrderStand,
  readAccount,
  readOrder,
  setPassword,
} from "../../test/order-fixtures";
import { buyAsStranger, openOrder, payOrder, payPage, tellOrder } from "../../test/order-flows";
import { listOwedEmails } from "../../test/owed-email-reads";
import {
  CARD_TOKEN,
  createInvoicedPurchase,
  listCoachesOf,
  listLiveEnrollments,
  listTransactions,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import { MS_PER_MINUTE } from "../../test/purchase-stand";
import { type RefusedWrites, refuseWrites } from "../../test/refused-writes";
import { after } from "../../test/renewal-fixtures";
import {
  createPlanOnSale,
  createProductOnSale,
  listPurchases,
} from "../../test/storefront-fixtures";

import { decryptCardToken } from "./card-token-cipher";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

describe("the confirmed payment of an address of nobody", () => {
  it("makes one athlete with the name of the order, without a password and with an empty profile", async () => {
    const stand = await createOrderStand(ids);
    const email = newEmail();
    const opened = await openOrder(stand, { email, name: "Taras Shchedryk" });

    await payOrder(stand, opened);

    const account = await readAccount(email);

    expect(account).toMatchObject({
      role: "ATHLETE",
      name: "Taras Shchedryk",
      password: null,
      timezone: "UTC",
      deletedAt: null,
    });
    expect(
      await cleanupRaw.athleteProfile.findMany({ where: { userId: account.id } }),
    ).toMatchObject([{ gender: null, heightCm: null, weightKg: null, profileSelections: null }]);
  });

  it("makes one purchase under the order's id, one payment and one period from the payment", async () => {
    const stand = await createOrderStand(ids);
    const { order, invoice, account } = await buyAsStranger(stand);
    const { product, price } = stand.onSale;
    const paidAt = stand.clock.now();
    const periodEnd = fourWeeksAfter(paidAt);

    expect(await listPurchasesFor(stand)).toMatchObject([
      {
        id: order.id,
        userId: account.id,
        productId: product.id,
        priceId: price.id,
        kind: "NEW",
        stage: "PAID",
        autoRenew: false,
        amountCents: price.amountCents,
        periodCount: price.periodCount,
        periodUnit: price.periodUnit,
        providerRef: invoice.providerRef,
        createdAt: paidAt,
      },
    ]);
    expect(await listTransactions(account.id)).toMatchObject([
      {
        kind: "ONE_OFF",
        status: "SUCCEEDED",
        amountCents: price.amountCents,
        providerTxId: invoice.providerRef,
        paidAt,
        periodStart: paidAt,
        periodEnd,
      },
    ]);
    expect(await readSubscriptionTo(account.id, stand.onSale)).toMatchObject({
      status: "ACTIVE",
      autoRenew: false,
      currentPeriodStart: paidAt,
      currentPeriodEnd: periodEnd,
    });
  });

  it("opens the plans of the program and assigns the coach", async () => {
    const stand = await createOrderStand(ids);
    const { account } = await buyAsStranger(stand);
    const [plan] = stand.onSale.plans;

    expect(await listLiveEnrollments(account.id)).toMatchObject([{ planId: plan?.id }]);
    expect(await listCoachesOf(account.id)).toEqual([plan?.creatorId]);
  });

  it("marks the order as paid and as the one that opened the account", async () => {
    const stand = await createOrderStand(ids);
    const { order } = await buyAsStranger(stand);

    expect(await readOrder(order.id)).toMatchObject({
      stage: "PAID",
      purchaseId: order.id,
      isAccountOpened: true,
      name: order.name,
      email: order.email,
      locale: order.locale,
    });
  });

  it("owes one letter and issues one link of 72 hours that nobody issued", async () => {
    const stand = await createOrderStand(ids);
    const { order, account } = await buyAsStranger(stand);
    const linkEndsAt = after(stand.clock.now(), LINK_LIFE_MS);

    expect(await listOwedEmails(account.id)).toMatchObject([
      { kind: "ACTIVE", eventKey: `active:${order.id}`, lapsesAt: linkEndsAt },
    ]);
    expect(await listLinksOf(account.id)).toMatchObject([
      { createdByAdminId: null, consumedAt: null, expiresAt: linkEndsAt },
    ]);
  });
});

describe("the card of an auto-renewing order", () => {
  it("is stored for the account that was made and opens for nobody else", async () => {
    const stand = await createOrderStand(ids);
    const { order, account } = await buyAsStranger(stand, { autoRenew: true });
    const subscription = await readSubscriptionTo(account.id, stand.onSale);
    const cardToken = subscription?.cardToken ?? "";

    expect(subscription).toMatchObject({ status: "ACTIVE", autoRenew: true });
    expect(cardToken).not.toContain(CARD_TOKEN);
    expect(decryptCardToken(cardToken, account.id)).toBe(CARD_TOKEN);
    expect(() => decryptCardToken(cardToken, order.id)).toThrow();
    expect(() => decryptCardToken(cardToken, stand.buyer.id)).toThrow();
  });

  it("is charged by the hourly run at the end of the period", async () => {
    const stand = await createOrderStand(ids);
    const { account } = await buyAsStranger(stand, { autoRenew: true });
    const [paid] = await listTransactions(account.id);
    const periodEnd = paid?.periodEnd ?? stand.clock.now();

    await setPassword(account.id);
    payCharges(stand);
    stand.clock.set(after(periodEnd, -MS_PER_MINUTE));
    await runOf(stand);
    expect(countCharges(stand)).toBe(0);

    stand.clock.set(after(periodEnd, MS_PER_MINUTE));
    await runOf(stand);

    expect(countCharges(stand)).toBe(1);
    expect(await listPurchases(account.id)).toMatchObject([{ kind: "NEW" }, { kind: "RENEWAL" }]);
    expect(await readSubscriptionTo(account.id, stand.onSale)).toMatchObject({
      status: "ACTIVE",
      currentPeriodStart: periodEnd,
      currentPeriodEnd: fourWeeksAfter(periodEnd),
    });
  });

  it("missing from the payment leaves what it leaves for an athlete's purchase of today", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand, { autoRenew: true });
    const ofAthlete = await createInvoicedPurchase(stand, { autoRenew: true });

    for (const invoice of [opened.invoice, ofAthlete.invoice]) {
      payInvoice(invoice, stand.clock.now(), null);
      await stand.webhook.receive(stand.payment.tell(invoice));
    }

    const account = await readAccount(opened.email);
    const today = await readSubscriptionTo(stand.buyer.id, stand.onSale);

    expect(await readSubscriptionTo(account.id, stand.onSale)).toEqual({
      ...today,
      id: expect.any(String),
      userId: account.id,
      createdAt: expect.any(Date),
      updatedAt: expect.any(Date),
    });
    expect(today).toMatchObject({ cardToken: null });
  });
});

type Change = [name: string, change: (stand: OrderStand) => Promise<unknown>];

const priceChange =
  (data: Parameters<typeof cleanupRaw.price.update>[0]["data"]): Change[1] =>
  ({ onSale }) =>
    cleanupRaw.price.update({ where: { id: onSale.price.id }, data });

const productChange =
  (data: Parameters<typeof cleanupRaw.product.update>[0]["data"]): Change[1] =>
  ({ onSale }) =>
    cleanupRaw.product.update({ where: { id: onSale.product.id }, data });

const CHANGES: Change[] = [
  ["the price is switched off", priceChange({ isActive: false })],
  [
    "the price costs more and lasts less",
    priceChange({ amountCents: 990_000, periodCount: 1, periodUnit: "DAY" }),
  ],
  [
    "a plan of the program is archived",
    ({ onSale }) =>
      cleanupRaw.trainingPlan.update({
        where: { id: onSale.plans[0]?.id ?? "" },
        data: { status: "ARCHIVED" },
      }),
  ],
  [
    "the product is deleted",
    productChange({ isActive: false, deletedAt: new Date("2027-03-10T12:00:30.000Z") }),
  ],
];

const createTwoPlanStand = async (): Promise<OrderStand> =>
  createOrderStand(
    ids,
    await createProductOnSale(ids, {
      plans: [await createPlanOnSale(ids), await createPlanOnSale(ids)],
    }),
  );

describe("a payment after the terms of the sale changed", () => {
  it.each(CHANGES)(
    "keeps the amount and the period of the start, and gives what a purchase of today gives, when %s",
    async (_name, change) => {
      const stand = await createTwoPlanStand();
      const opened = await openOrder(stand);
      const ofAthlete = await createInvoicedPurchase(stand);

      await change(stand);
      payPage(stand, opened);
      payInvoice(ofAthlete.invoice, stand.clock.now());
      await Promise.allSettled([tellOrder(stand, opened)]);
      await Promise.allSettled([stand.webhook.receive(stand.payment.tell(ofAthlete.invoice))]);

      const account = await readAccount(opened.email);
      const paidAt = stand.clock.now();

      expect(await listTransactions(account.id)).toMatchObject([
        {
          amountCents: stand.onSale.price.amountCents,
          periodStart: paidAt,
          periodEnd: fourWeeksAfter(paidAt),
        },
      ]);

      const plansOf = async (userId: string) =>
        (await listLiveEnrollments(userId)).map(({ planId }) => planId).sort();

      expect(await plansOf(account.id)).toEqual(await plansOf(stand.buyer.id));
      expect(await listCoachesOf(account.id)).toEqual(await listCoachesOf(stand.buyer.id));
    },
  );
});

type RefusedWrite = Pick<Parameters<typeof refuseWrites>[0], "table" | "column">;

const REFUSED_WRITES: [name: string, write: RefusedWrite][] = [
  ["the purchase", { table: "app_purchases", column: "id" }],
  ["the subscription", { table: "app_subscriptions", column: "productId" }],
  ["the payment", { table: "app_transactions", column: "providerTxId" }],
  ["the letter", { table: "app_billing_emails", column: "eventKey" }],
];

describe("a payment that fails inside its transaction", () => {
  it.each(REFUSED_WRITES)(
    "leaves no account, no purchase and the order as it was, and succeeds when it is told again: %s",
    async (_name, { table, column }) => {
      const stand = await createOrderStand(ids);
      const opened = await openOrder(stand);
      const { order, invoice, email } = opened;
      const values: Record<string, string> = {
        id: order.id,
        productId: stand.onSale.product.id,
        providerTxId: invoice.providerRef,
        eventKey: `active:${order.id}`,
      };
      let refusal: RefusedWrites | undefined;

      payPage(stand, opened);

      try {
        refusal = await refuseWrites({ table, column, value: values[column] ?? "" });
        await expect(tellOrder(stand, opened)).rejects.toThrow();
        expect(await refusal.countRefused()).toBeGreaterThan(0);
      } finally {
        await refusal?.allow();
      }

      expect(await findAccount(email)).toBeNull();
      expect(await listPurchasesFor(stand)).toEqual([]);
      expect(await readOrder(order.id)).toMatchObject({
        stage: "OPEN",
        purchaseId: null,
        isAccountOpened: false,
      });

      await tellOrder(stand, opened);

      const account = await readAccount(email);

      expect(await listPurchasesFor(stand)).toMatchObject([{ id: order.id, stage: "PAID" }]);
      expect(await listOwedEmails(account.id)).toHaveLength(1);
      expect(await listLinksOf(account.id)).toHaveLength(1);
    },
  );
});
