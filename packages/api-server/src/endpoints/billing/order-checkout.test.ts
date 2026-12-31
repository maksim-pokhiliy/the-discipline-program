import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { createGate, outcomeOf } from "../../test/concurrency";
import { refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createHolder,
  createOrderStand,
  type OrderStand,
  readOrder,
} from "../../test/order-fixtures";
import {
  buyAsAthlete,
  openCheckout,
  payPage,
  PLATFORM_URL,
  SITE_URL,
  startAsHolder,
  tellOrder,
} from "../../test/order-flows";
import { listLiveEnrollments } from "../../test/payment-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND } from "../../test/purchase-stand";
import { listPurchases } from "../../test/storefront-fixtures";

const PAUSE_MS = 20;
const NO_PAYMENT_KEPT = { kind: "refused", statusCode: 410, code: "GONE" };

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const createHolderStand = async (overrides: Parameters<typeof startAsHolder>[2] = {}) => {
  const stand = await createOrderStand(ids);
  const holder = await createHolder(ids);

  return {
    stand,
    holder,
    started: await startAsHolder(stand, holder, { locale: "uk", ...overrides }),
  };
};

const countPages = ({ payment }: OrderStand): number => payment.countCalls("createPurchase");

describe("the address of an account holder's order, opened by an athlete who has nothing", () => {
  it("leads to the bank's page of a purchase of his own, which returns to the site with a new secret", async () => {
    const { stand, holder, started } = await createHolderStand();
    const { location, invoice, purchase, secret } = await openCheckout(stand, started);

    expect(location).toBe(invoice.pageUrl);
    expect(purchase).toMatchObject({
      userId: holder.id,
      stage: "OPEN",
      priceId: stand.onSale.price.id,
      autoRenew: false,
    });
    expect(invoice.input.redirectUrl).toBe(`${SITE_URL}/purchase?secret=${secret}`);
    expect(secret).toMatch(/^[\w-]{43}$/);
    expect(await stand.orders.readStatus(secret)).toEqual({ state: "CHECKING", locale: "uk" });

    const order = await readOrder(started.orderId);

    expect(order).toMatchObject({ stage: "SIGN_IN", purchaseId: purchase.id });
    expect(JSON.stringify(order)).not.toContain(secret);
  });

  it("sends the invoice of today in everything but the return address", async () => {
    const { stand, holder, started } = await createHolderStand({ autoRenew: true });
    const { invoice } = await openCheckout(stand, started);
    const { buyer, onSale } = stand;

    await stand.api.start(buyer.id, { priceId: onSale.price.id, autoRenew: true });

    const today = stand.payment.invoices[1]?.input;

    expect(invoice.input).toEqual({
      ...today,
      reference: invoice.input.reference,
      redirectUrl: invoice.input.redirectUrl,
      storeCard: { walletId: holder.id },
    });
    expect(today?.storeCard).toEqual({ walletId: buyer.id });
  });

  it("buys for the account that signed in, whatever address was typed", async () => {
    const { stand, holder, started } = await createHolderStand();
    const other = await createHolder(ids);
    const { purchase } = await openCheckout(stand, { ...started, holder: other });

    expect(purchase.userId).toBe(other.id);
    expect(await listPurchases(holder.id)).toEqual([]);
  });

  it("charges the price of the moment and not the one of the start", async () => {
    const { stand, started } = await createHolderStand();

    await cleanupRaw.price.update({
      where: { id: stand.onSale.price.id },
      data: { amountCents: 77_700 },
    });

    const { invoice, purchase } = await openCheckout(stand, started);

    expect(invoice.input.amountCents).toBe(77_700);
    expect(purchase.amountCents).toBe(77_700);
  });
});

describe("the same address opened again", () => {
  it("leads to the same page before he pays, without a second invoice", async () => {
    const { stand, holder, started } = await createHolderStand();
    const first = await openCheckout(stand, started);
    const second = await openCheckout(stand, started);

    expect(second.location).toBe(first.location);
    expect(countPages(stand)).toBe(1);
    expect(await listPurchases(holder.id)).toHaveLength(1);
    expect(await stand.orders.readStatus(first.secret)).toMatchObject({ state: "CHECKING" });
  });

  it("leads both of two requests at once to one page, and waits by the second", async () => {
    const { stand, holder, started } = await createHolderStand();
    const { orderId } = started;
    const bank = createGate();

    stand.payment.hooks.beforeCreate = () => bank.pass();
    stand.hooks.onWait = async () => {
      if (stand.waits.length >= 3) {
        bank.open();
      }

      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    };

    const [first, second] = await Promise.all([
      stand.orders.openForAthlete(orderId, holder.id),
      stand.orders.openForAthlete(orderId, holder.id),
    ]);

    expect(first.location).toBe(stand.payment.invoices[0]?.pageUrl);
    expect(second).toEqual(first);
    expect(countPages(stand)).toBe(1);
    expect(new Set(stand.waits)).toEqual(new Set([MS_PER_SECOND]));
  });

  it("leads to a new page with a new secret after the hour of the page, and the old secret is dead", async () => {
    const { stand, started } = await createHolderStand();
    const first = await openCheckout(stand, started);

    first.invoice.status = "EXPIRED";
    stand.clock.advance(MS_PER_HOUR + MS_PER_MINUTE);

    const second = await openCheckout(stand, started);

    expect(second.location).not.toBe(first.location);
    expect(second.secret).not.toBe(first.secret);
    expect(await stand.orders.readStatus(second.secret)).toMatchObject({ state: "CHECKING" });
    expect(await outcomeOf(stand.orders.readStatus(first.secret))).toMatchObject({
      kind: "refused",
      statusCode: 404,
    });
  });
});

describe("a page of the same terms that the athlete has opened on the platform", () => {
  it("is the page he is led to, and the order gets no secret", async () => {
    const { stand, holder, started } = await createHolderStand();
    const { pageUrl } = await stand.api.start(holder.id, {
      priceId: stand.onSale.price.id,
      autoRenew: false,
    });
    const [purchase] = await listPurchases(holder.id);

    expect(await stand.orders.openForAthlete(started.orderId, holder.id)).toEqual({
      location: pageUrl,
    });
    expect(countPages(stand)).toBe(1);
    expect(await readOrder(started.orderId)).toMatchObject({
      purchaseId: purchase?.id,
      secretHash: null,
    });
  });
});

describe("a price that has become free since the start", () => {
  it("grants the program as today and leads to his home on the platform", async () => {
    const { stand, holder, started } = await createHolderStand();

    await cleanupRaw.price.update({
      where: { id: stand.onSale.price.id },
      data: { amountCents: 0, autoRenew: false },
    });

    const { location } = await stand.orders.openForAthlete(started.orderId, holder.id);
    const { origin, pathname } = new URL(location, PLATFORM_URL);

    expect(origin + pathname).toBe(`${PLATFORM_URL}/athlete`);
    expect(await listLiveEnrollments(holder.id)).toMatchObject([
      { planId: stand.onSale.plans[0]?.id },
    ]);
    expect(countPages(stand)).toBe(0);
  });
});

describe("the answer to the secret of an account holder's order", () => {
  it.each(["CLAIMED", "OPEN", "UNCONFIRMED"] as const)(
    "is that it is being checked while his purchase is %s",
    async (stage) => {
      const { stand, started } = await createHolderStand();
      const { purchase, secret } = await openCheckout(stand, started);

      await cleanupRaw.purchase.update({ where: { id: purchase.id }, data: { stage } });

      expect(await stand.orders.readStatus(secret)).toEqual({ state: "CHECKING", locale: "uk" });
    },
  );

  it("tells the end of the period also when the time was added, and never his address", async () => {
    const { stand, holder, started } = await createHolderStand();

    await buyAsAthlete({ ...stand, buyer: holder });

    const opened = await openCheckout(stand, started);

    payPage(stand, opened);
    await tellOrder(stand, opened);

    const answer = await stand.orders.readStatus(opened.secret);

    expect(answer).toMatchObject({
      state: "RECEIVED",
      access: { endsAt: expect.any(Date), nextChargeAt: null },
      account: { hasPassword: true },
    });
    expect(JSON.stringify(answer)).not.toContain(holder.email);
  });

  it("gives the price and the program back without a name and an address when it did not go through", async () => {
    const { stand, started } = await createHolderStand();
    const { purchase, secret } = await openCheckout(stand, started);
    const { product, price } = stand.onSale;

    await cleanupRaw.purchase.update({ where: { id: purchase.id }, data: { stage: "CLOSED" } });

    expect(await stand.orders.readStatus(secret)).toEqual({
      state: "NOT_PAID",
      locale: "uk",
      retry: {
        program: { productId: product.id, slug: product.slug, title: product.title },
        priceId: price.id,
        autoRenew: false,
        name: null,
        email: null,
      },
    });
  });

  it("follows the question to the bank, which makes a paid page a paid purchase", async () => {
    const { stand, started } = await createHolderStand();
    const opened = await openCheckout(stand, started);

    payPage(stand, opened);
    await stand.orders.askBank(opened.secret);

    expect(await stand.orders.readStatus(opened.secret)).toMatchObject({ state: "RECEIVED" });
  });
});

describe("the repair and the letter by the secret of an account holder's order", () => {
  it("are not for him: to write to us, and the password is set", async () => {
    const { stand, holder, started } = await createHolderStand();
    const opened = await openCheckout(stand, started);

    payPage(stand, opened);
    await tellOrder(stand, opened);

    expect(
      await stand.orders.fixEmail({ secret: opened.secret, email: "another@orders.test" }),
    ).toEqual({ outcome: "WRITE_TO_US" });
    expect(await stand.orders.sendLetter(opened.secret)).toEqual({ outcome: "PASSWORD_SET" });
    expect(await cleanupRaw.user.findUnique({ where: { id: holder.id } })).toMatchObject({
      email: holder.email,
    });
  });

  it("give no letter with 410 while the order is not paid", async () => {
    const { stand, started } = await createHolderStand();
    const { secret } = await openCheckout(stand, started);

    expect(await outcomeOf(stand.orders.sendLetter(secret))).toMatchObject(NO_PAYMENT_KEPT);
  });

  it("give no letter with 410 after the payment was returned in full", async () => {
    const { stand, started } = await createHolderStand();
    const opened = await openCheckout(stand, started);

    payPage(stand, opened);
    await tellOrder(stand, opened);
    refundInvoice(opened.invoice, stand.clock.now());
    await tellOrder(stand, opened);

    expect(await outcomeOf(stand.orders.sendLetter(opened.secret))).toMatchObject(NO_PAYMENT_KEPT);
  });
});
