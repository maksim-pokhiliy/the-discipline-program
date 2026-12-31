import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { payCharges, runOf } from "../../test/billing-run-fixtures";
import { listLetterRows, readLanguageOf, setLanguage } from "../../test/buyer-language-fixtures";
import { failInvoice, payInvoice, refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createAccount,
  createHolder,
  createOrderStand,
  type OrderStand,
  readAccount,
  readOrder,
  setPassword,
} from "../../test/order-fixtures";
import {
  buyAsAthlete,
  buyAsStranger,
  openCheckout,
  openOrder,
  payOrder,
  payPage,
  startAsHolder,
  tellOrder,
} from "../../test/order-flows";
import { listTransactions } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const PART_CENTS = 20_000;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const buyAsHolder = async (stand: OrderStand, holder: User, locale: string) => {
  const opened = await openCheckout(stand, await startAsHolder(stand, holder, { locale }));

  payPage(stand, opened);
  await tellOrder(stand, opened);

  return opened;
};

type Buyer = [name: string, buy: (stand: OrderStand, locale: string) => Promise<string>];

const BUYERS: Buyer[] = [
  ["a new buyer", async (stand, locale) => (await buyAsStranger(stand, { locale })).account.id],
  [
    "a buyer without a password",
    async (stand, locale) => {
      const { id, email } = await createAccount(ids);

      await buyAsStranger(stand, { email, locale });

      return id;
    },
  ],
  [
    "a holder of an account",
    async (stand, locale) => {
      const holder = await createHolder(ids);

      await buyAsHolder(stand, holder, locale);

      return holder.id;
    },
  ],
];

describe("a purchase that carries a language, once it is paid", () => {
  it.each(BUYERS)(
    "gives it to the account, and the letter of that purchase has it already: %s",
    async (_name, buy) => {
      const userId = await buy(await createOrderStand(ids), "uk");

      expect(await readLanguageOf(userId)).toBe("uk");
      expect(await listLetterRows(userId)).toMatchObject([{ kind: "ACTIVE", locale: "uk" }]);
    },
  );

  it("takes the place of the language of an earlier one", async () => {
    const holder = await createHolder(ids);
    const stand = await createOrderStand(ids);

    await setLanguage(holder.id, "uk");
    await buyAsHolder(stand, holder, "en");

    expect(await readLanguageOf(holder.id)).toBe("en");
    expect(await listLetterRows(holder.id)).toMatchObject([{ kind: "ACTIVE", locale: "en" }]);
  });

  it("is stored as the order has it when the letters have no words for it", async () => {
    const { account } = await buyAsStranger(await createOrderStand(ids), { locale: "pl" });

    expect(await readLanguageOf(account.id)).toBe("pl");
    expect(await listLetterRows(account.id)).toMatchObject([{ kind: "ACTIVE", locale: "en" }]);
  });

  it("gives it when a part of the money is back already", async () => {
    const stand = await createOrderStand(ids);
    const { id, email } = await createAccount(ids);
    const opened = await openOrder(stand, { email, locale: "uk" });

    payPage(stand, opened);
    refundInvoice(opened.invoice, stand.clock.now(), PART_CENTS);
    await tellOrder(stand, opened);

    expect(await readLanguageOf(id)).toBe("uk");
  });
});

describe("two purchases in two languages", () => {
  it("leave the language of the one that is recorded last, whichever was paid first", async () => {
    const stand = await createOrderStand(ids);
    const { id, email } = await createAccount(ids);
    const paidFirst = await openOrder(stand, { email, locale: "uk" });
    const paidLater = await openOrder(stand, { email, locale: "en" });

    payInvoice(paidFirst.invoice, stand.clock.now());
    payInvoice(paidLater.invoice, after(stand.clock.now(), MS_PER_MINUTE));
    stand.clock.advance(MS_PER_HOUR);
    await tellOrder(stand, paidLater);
    await tellOrder(stand, paidFirst);

    expect(await readLanguageOf(id)).toBe("uk");
    expect(await listTransactions(id)).toHaveLength(2);
  });

  it("are not mixed up when the payment of the first is told a second time", async () => {
    const stand = await createOrderStand(ids);
    const { id, email } = await createAccount(ids);
    const first = await openOrder(stand, { email, locale: "uk" });

    await payOrder(stand, first);
    await buyAsStranger(stand, { email, locale: "en" });
    await tellOrder(stand, first);

    expect(await readLanguageOf(id)).toBe("en");
    expect(await listTransactions(id)).toHaveLength(2);
  });
});

type OrderOfPage = { locale: string; startedAfterMs: number };

const ORDERS_OF_ONE_PAGE: [name: string, orders: [OrderOfPage, OrderOfPage]][] = [
  [
    "in the order they were started",
    [
      { locale: "uk", startedAfterMs: 0 },
      { locale: "en", startedAfterMs: MS_PER_MINUTE },
    ],
  ],
  [
    "the newer one first",
    [
      { locale: "en", startedAfterMs: MS_PER_MINUTE },
      { locale: "uk", startedAfterMs: 0 },
    ],
  ],
];

describe("two orders of one account that lead to one purchase page", () => {
  it.each(ORDERS_OF_ONE_PAGE)(
    "leave the language of the newer one once the page is paid: written and opened %s",
    async (_name, orders) => {
      const stand = await createOrderStand(ids);
      const holder = await createHolder(ids);
      const startedAt = stand.clock.now();
      const opened = [];

      for (const { locale, startedAfterMs } of orders) {
        stand.clock.set(after(startedAt, startedAfterMs));
        opened.push(await openCheckout(stand, await startAsHolder(stand, holder, { locale })));
      }

      const [page, again] = opened;

      if (page === undefined || again === undefined) {
        throw new Error("two orders were to be opened");
      }

      stand.clock.set(after(startedAt, MS_PER_HOUR / 2));
      payPage(stand, page);
      await tellOrder(stand, page);

      const kept = await Promise.all(opened.map(({ orderId }) => readOrder(orderId)));

      expect(kept.map(({ purchaseId }) => purchaseId)).toEqual([
        page.purchase.id,
        page.purchase.id,
      ]);
      expect(kept.map(({ createdAt }) => createdAt)).toEqual(
        orders.map(({ startedAfterMs }) => after(startedAt, startedAfterMs)),
      );
      expect(await listTransactions(holder.id)).toHaveLength(1);
      expect(await readLanguageOf(holder.id)).toBe("en");
      expect(await listLetterRows(holder.id)).toMatchObject([{ kind: "ACTIVE", locale: "en" }]);
    },
  );
});

type Silent = [name: string, go: (stand: OrderStand, account: User) => Promise<unknown>];

const inUkrainian = (stand: OrderStand, { email }: User, autoRenew = false) =>
  openOrder(stand, { email, locale: "uk", autoRenew });

const SILENT: Silent[] = [
  ["a purchase that has no order", (stand, account) => buyAsAthlete({ ...stand, buyer: account })],
  ["an order that nobody pays for", inUkrainian],
  [
    "an order whose time is over",
    async (stand, account) => {
      await inUkrainian(stand, account);
      stand.clock.advance(2 * MS_PER_DAY);
      await runOf(stand);
    },
  ],
  [
    "a declined card",
    async (stand, account) => {
      const opened = await inUkrainian(stand, account);

      failInvoice(opened.invoice, stand.clock.now(), "59");
      await tellOrder(stand, opened);
    },
  ],
  [
    "a payment that is first seen returned in full",
    async (stand, account) => {
      const opened = await inUkrainian(stand, account);

      payPage(stand, opened);
      refundInvoice(opened.invoice, stand.clock.now());
      await tellOrder(stand, opened);
    },
  ],
];

describe("the language of an account", () => {
  it.each(SILENT)("is not changed by %s", async (_name, go) => {
    const stand = await createOrderStand(ids);
    const account = await createAccount(ids, { locale: "en" });

    await go(stand, account);

    expect(await readLanguageOf(account.id)).toBe("en");
  });

  it.each(["en", null])(
    "is not written by a payment of a holder that is recorded when it is returned in full: %s before",
    async (locale) => {
      const stand = await createOrderStand(ids);
      const holder = await createHolder(ids, { locale });
      const opened = await openCheckout(
        stand,
        await startAsHolder(stand, holder, { locale: "uk" }),
      );

      payPage(stand, opened);
      refundInvoice(opened.invoice, stand.clock.now());
      await tellOrder(stand, opened);

      expect(
        (await listTransactions(holder.id)).map(({ kind, periodStart }) => [kind, periodStart]),
      ).toEqual([
        ["ONE_OFF", null],
        ["REFUND", null],
      ]);
      expect(await readAccount(holder.email)).toEqual(holder);
    },
  );

  it("is not changed by a renewal of a purchase in another language", async () => {
    const stand = await createOrderStand(ids);
    const { account } = await buyAsStranger(stand, { locale: "uk", autoRenew: true });

    await setPassword(account.id);
    await setLanguage(account.id, "en");
    payCharges(stand);
    stand.clock.advance(28 * MS_PER_DAY);
    await runOf(stand);

    expect(await listTransactions(account.id)).toHaveLength(2);
    expect(await readLanguageOf(account.id)).toBe("en");
  });

  it("is not changed for an account that is deleted when the payment is recorded", async () => {
    const stand = await createOrderStand(ids);
    const holder = await createHolder(ids, { locale: "en" });
    const opened = await openCheckout(stand, await startAsHolder(stand, holder, { locale: "uk" }));

    await cleanupRaw.user.update({
      where: { id: holder.id },
      data: { deletedAt: stand.clock.now() },
    });
    payInvoice(opened.invoice, stand.clock.now());
    await stand.webhook.receive(stand.payment.tell(opened.invoice));

    expect(await listTransactions(holder.id)).toHaveLength(1);
    expect(await readLanguageOf(holder.id)).toBe("en");
  });

  it("is not written again when it is the same", async () => {
    const stand = await createOrderStand(ids);
    const holder = await createHolder(ids, { locale: "uk" });

    await buyAsHolder(stand, holder, "uk");

    expect(await listTransactions(holder.id)).toHaveLength(1);
    expect(await readAccount(holder.email)).toEqual(holder);
  });
});

describe("the log of a payment", () => {
  it("has the lines it had before there were languages, and names none", async () => {
    const stand = await createOrderStand(ids);

    await buyAsStranger(stand, { locale: "uk" });

    const told = observers.lines.filter(({ message }) => message.startsWith("billing."));

    expect(told.map(({ level, message }) => `${level} ${message}`)).toEqual([
      "info billing.order.started",
      "info billing.order.opened",
      "info billing.webhook.recorded",
      "info billing.order.became_purchase",
      "info billing.payment.applied",
      "info billing.purchase.delivered",
    ]);
    expect(JSON.stringify(told)).not.toContain('"uk"');
  });
});
