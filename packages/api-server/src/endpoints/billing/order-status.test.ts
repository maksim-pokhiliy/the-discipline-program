import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { DECLINED_BY_BANK } from "../../test/billing-run-fixtures";
import { outcomeOf } from "../../test/concurrency";
import { refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  changeOrder,
  cleanupOrderFixtures,
  createAccount,
  createHolder,
  createOrderStand,
  deleteAccount,
  fourWeeksAfter,
  newEmail,
  type OrderStand,
  setPassword,
} from "../../test/order-fixtures";
import {
  BUYER_NAME,
  buyAsStranger,
  type OpenedOrder,
  openOrder,
  payOrder,
  tellOrder,
} from "../../test/order-flows";
import { createRenewingSubscription, type RowForm } from "../../test/renewal-fixtures";

const UNKNOWN_SECRET = "a".repeat(43);

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

type Stage = Parameters<typeof changeOrder>[1];

const programOf = ({ onSale: { product } }: OrderStand) => ({
  productId: product.id,
  slug: product.slug,
  title: product.title,
});

const retryOf = (stand: OrderStand, { order }: OpenedOrder) => ({
  program: programOf(stand),
  priceId: stand.onSale.price.id,
  autoRenew: order.autoRenew,
  name: BUYER_NAME,
  email: order.email,
});

const BEING_CHECKED: [name: string, data: Stage][] = [
  ["a page without a decline", { stage: "OPEN", failureCode: null }],
  ["a claim without a page", { stage: "CLAIMED", providerRef: null }],
  ["a payment that does not match", { stage: "UNCONFIRMED", failureCode: "MISMATCH" }],
  ["a page without an end", { stage: "UNCONFIRMED", failureCode: "NO_END" }],
];

describe("the answer to the secret of an unsettled order", () => {
  it.each(BEING_CHECKED)(
    "is that it is being checked, and its language: %s",
    async (_name, data) => {
      const stand = await createOrderStand(ids);
      const { order, secret } = await openOrder(stand, { locale: "en" });

      await changeOrder(order.id, data);

      expect(await stand.orders.readStatus(secret)).toEqual({ state: "CHECKING", locale: "en" });
    },
  );
});

const NOT_PAID: [name: string, data: Stage][] = [
  ["a decline that was heard", { stage: "OPEN", failureCode: DECLINED_BY_BANK }],
  ["a page that ended", { stage: "CLOSED" }],
  ["money returned in full before anything else was heard", { stage: "REFUNDED" }],
];

describe("the answer to the secret of an order that did not go through", () => {
  it.each(NOT_PAID)(
    "gives what the dialog needs to be filled in again: %s",
    async (_name, data) => {
      const stand = await createOrderStand(ids);
      const opened = await openOrder(stand, { autoRenew: true, locale: "uk" });

      await changeOrder(opened.order.id, data);

      expect(await stand.orders.readStatus(opened.secret)).toEqual({
        state: "NOT_PAID",
        locale: "uk",
        retry: retryOf(stand, opened),
      });
    },
  );

  it("is the same after a payment that was returned in full later", async () => {
    const stand = await createOrderStand(ids);
    const paid = await buyAsStranger(stand, { locale: "uk" });

    refundInvoice(paid.invoice, stand.clock.now());
    await tellOrder(stand, paid);

    expect(await stand.orders.readStatus(paid.secret)).toEqual({
      state: "NOT_PAID",
      locale: "uk",
      retry: retryOf(stand, paid),
    });
  });

  it("holds no name and no email once an account with a password has the address", async () => {
    const stand = await createOrderStand(ids);
    const email = newEmail();
    const opened = await openOrder(stand, { email, locale: "uk" });

    await changeOrder(opened.order.id, { stage: "CLOSED" });
    await createHolder(ids, { email });

    expect(await stand.orders.readStatus(opened.secret)).toEqual({
      state: "NOT_PAID",
      locale: "uk",
      retry: { ...retryOf(stand, opened), name: null, email: null },
    });
  });
});

describe("the answer to the secret of a paid order", () => {
  it("tells the program, the money, the end of the period and the address while there is no password", async () => {
    const stand = await createOrderStand(ids);
    const { secret, email } = await buyAsStranger(stand, { locale: "uk" });

    expect(await stand.orders.readStatus(secret)).toEqual({
      state: "RECEIVED",
      locale: "uk",
      program: programOf(stand),
      amountCents: stand.onSale.price.amountCents,
      currency: "UAH",
      access: { endsAt: fourWeeksAfter(stand.clock.now()), nextChargeAt: null },
      account: { hasPassword: false, email },
    });
  });

  it("tells the next charge when it renews", async () => {
    const stand = await createOrderStand(ids);
    const { secret } = await buyAsStranger(stand, { autoRenew: true });
    const endsAt = fourWeeksAfter(stand.clock.now());

    expect(await stand.orders.readStatus(secret)).toMatchObject({
      state: "RECEIVED",
      access: { endsAt, nextChargeAt: endsAt },
    });
  });

  it("holds no email and no name anywhere once the password is set", async () => {
    const stand = await createOrderStand(ids);
    const { secret, email, account } = await buyAsStranger(stand);

    await setPassword(account.id);

    const answer = await stand.orders.readStatus(secret);

    expect(answer).toMatchObject({ state: "RECEIVED", account: { hasPassword: true } });
    expect(JSON.stringify(answer)).not.toContain(email);
    expect(JSON.stringify(answer)).not.toContain(BUYER_NAME);
  });

  it("tells the amount that was paid after the price has changed", async () => {
    const stand = await createOrderStand(ids);
    const { secret } = await buyAsStranger(stand);

    await cleanupRaw.price.update({
      where: { id: stand.onSale.price.id },
      data: { amountCents: 1 },
    });

    expect(await stand.orders.readStatus(secret)).toMatchObject({
      state: "RECEIVED",
      amountCents: stand.onSale.price.amountCents,
    });
  });
});

const ONE_OFF = { autoRenew: false, cardToken: null };

const payOver = async (form: RowForm, hasPassword: boolean) => {
  const stand = await createOrderStand(ids);
  const email = newEmail();
  const opened = await openOrder(stand, { email });
  const buyer = await (hasPassword ? createHolder : createAccount)(ids, { email });

  await createRenewingSubscription(
    { ...stand, buyer },
    { form, subscription: form === "in-grace" ? {} : ONE_OFF },
  );
  await payOrder(stand, opened);

  return { stand, answer: await stand.orders.readStatus(opened.secret) };
};

describe("the end of the period in the answer about a payment without a sign-in", () => {
  it.each<[name: string, form: RowForm, hasPassword: boolean]>([
    ["without a password", "running", false],
    ["with a password", "running", true],
    ["in the grace, without a password", "in-grace", false],
    ["in the grace, with a password", "in-grace", true],
  ])(
    "is left out when the time was added to a period the account had: %s",
    async (_name, form, hasPassword) => {
      const { answer } = await payOver(form, hasPassword);

      expect(answer).toMatchObject({ state: "RECEIVED", access: null });
    },
  );

  it("is told when the old period was over", async () => {
    const { stand, answer } = await payOver("expired", false);

    expect(answer).toMatchObject({
      state: "RECEIVED",
      access: { endsAt: fourWeeksAfter(stand.clock.now()), nextChargeAt: null },
    });
  });
});

describe("a secret that opens nothing", () => {
  it("is answered alike whether it is unknown, malformed, of a deleted order or of a deleted account", async () => {
    const stand = await createOrderStand(ids);
    const gone = await openOrder(stand);
    const ofDeleted = await buyAsStranger(stand);

    await cleanupRaw.purchaseOrder.delete({ where: { id: gone.order.id } });
    ids.buyerIds.push(ofDeleted.account.id);
    await deleteAccount(ofDeleted.account, stand.clock.now());

    const secrets = [
      UNKNOWN_SECRET,
      "short",
      "b".repeat(200),
      "не той секрет / + =",
      gone.secret,
      ofDeleted.secret,
    ];
    const outcomes: Awaited<ReturnType<typeof outcomeOf>>[] = [];

    for (const secret of secrets) {
      outcomes.push(await outcomeOf(stand.orders.readStatus(secret)));
    }

    expect(outcomes[0]).toMatchObject({ kind: "refused", statusCode: 404, code: "NOT_FOUND" });
    expect(outcomes).toEqual(secrets.map(() => outcomes[0]));
  });

  it("is never the secret of another order", async () => {
    const stand = await createOrderStand(ids);
    const [one, other] = [await buyAsStranger(stand), await buyAsStranger(stand)];

    expect(await stand.orders.readStatus(one.secret)).toMatchObject({
      account: { email: one.email },
    });
    expect(await stand.orders.readStatus(other.secret)).toMatchObject({
      account: { email: other.email },
    });
  });
});

describe("reading the answer", () => {
  it("never asks the bank", async () => {
    const stand = await createOrderStand(ids);
    const open = await openOrder(stand);
    const paid = await buyAsStranger(stand);
    const before = [...stand.payment.calls];

    await stand.orders.readStatus(open.secret);
    await stand.orders.readStatus(paid.secret);

    expect(stand.payment.calls).toEqual(before);
  });
});
