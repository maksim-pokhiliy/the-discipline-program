import { type PurchaseKind, type Subscription } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds, createTestPrice } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { payInvoice } from "../../test/fake-payment";
import {
  cleanupOrderFixtures,
  createAccount,
  createOrderStand,
  fourWeeksAfter,
  newEmail,
} from "../../test/order-fixtures";
import { openOrder, tellOrder } from "../../test/order-flows";
import { listTransactions, readSubscriptionTo, storedCardOf } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_MINUTE, PURCHASE_NOW } from "../../test/purchase-stand";
import {
  after,
  createRenewingSubscription,
  GRACE_MS,
  type RenewingOptions,
} from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";

import { decryptCardToken } from "./card-token-cipher";

const NEW_CARD = "synthetic-card-token-02";
const STARTED_AT = PURCHASE_NOW;
const PAID_AT = after(STARTED_AT, MS_PER_MINUTE);
const RUNNING_END = after(STARTED_AT, 7 * MS_PER_DAY);
const GRACE_PERIOD_END = after(STARTED_AT, -MS_PER_DAY);
const LONG_AGO = after(STARTED_AT, -7 * MS_PER_DAY);
const ONE_OFF = { autoRenew: false, cardToken: null };

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

type Given = {
  startsAt: Date;
  renews: boolean;
  isCanceled?: boolean;
  card: "none" | "old" | "new";
  price: "old" | "new";
};

type Row = {
  state: string;
  row: RenewingOptions | null;
  kind: PurchaseKind;
  oneOff: Given;
  renewing: Given;
};

const ONE_OFF_GIVEN = { renews: false, card: "none", price: "new" } as const;
const RENEWING_GIVEN = { renews: true, card: "new", price: "new" } as const;

const ROWS: Row[] = [
  {
    state: "no subscription",
    row: null,
    kind: "NEW",
    oneOff: { startsAt: PAID_AT, ...ONE_OFF_GIVEN },
    renewing: { startsAt: PAID_AT, ...RENEWING_GIVEN },
  },
  {
    state: "one that is over and was never cancelled",
    row: { form: "expired" },
    kind: "NEW",
    oneOff: { startsAt: PAID_AT, ...ONE_OFF_GIVEN },
    renewing: { startsAt: PAID_AT, ...RENEWING_GIVEN },
  },
  {
    state: "an active one that does not renew",
    row: { form: "running", subscription: ONE_OFF },
    kind: "EXTENSION",
    oneOff: { startsAt: RUNNING_END, ...ONE_OFF_GIVEN },
    renewing: { startsAt: RUNNING_END, ...RENEWING_GIVEN },
  },
  {
    state: "an active one that renews",
    row: { form: "running" },
    kind: "EXTENSION",
    oneOff: { startsAt: RUNNING_END, renews: true, card: "old", price: "old" },
    renewing: { startsAt: RUNNING_END, ...RENEWING_GIVEN },
  },
  {
    state: "one in the grace",
    row: { form: "in-grace" },
    kind: "PAY_NOW",
    oneOff: { startsAt: GRACE_PERIOD_END, ...ONE_OFF_GIVEN },
    renewing: { startsAt: GRACE_PERIOD_END, ...RENEWING_GIVEN },
  },
  {
    state: "one whose grace is over",
    row: {
      form: "in-grace",
      endsAt: LONG_AGO,
      subscription: { graceEndsAt: after(LONG_AGO, GRACE_MS), nextChargeAt: null },
    },
    kind: "NEW",
    oneOff: { startsAt: PAID_AT, ...ONE_OFF_GIVEN },
    renewing: { startsAt: PAID_AT, ...RENEWING_GIVEN },
  },
  {
    state: "one cancelled before the payment that is still open",
    row: { form: "cancelled" },
    kind: "EXTENSION",
    oneOff: { startsAt: RUNNING_END, ...ONE_OFF_GIVEN },
    renewing: { startsAt: RUNNING_END, ...RENEWING_GIVEN },
  },
  {
    state: "one cancelled before the payment that is over",
    row: { form: "cancelled", endsAt: after(STARTED_AT, -MS_PER_DAY) },
    kind: "NEW",
    oneOff: { startsAt: PAID_AT, ...ONE_OFF_GIVEN },
    renewing: { startsAt: PAID_AT, ...RENEWING_GIVEN },
  },
  {
    state: "one cancelled after the payment",
    row: {
      form: "cancelled",
      subscription: { canceledAt: after(PAID_AT, MS_PER_MINUTE) },
    },
    kind: "EXTENSION",
    oneOff: { startsAt: RUNNING_END, renews: false, isCanceled: true, card: "none", price: "old" },
    renewing: {
      startsAt: RUNNING_END,
      renews: false,
      isCanceled: true,
      card: "none",
      price: "old",
    },
  },
];

const NAMED_ROWS = ROWS.map((row): [state: string, row: Row] => [row.state, row]);

const cardOf = ({ cardToken }: Subscription, userId: string): Given["card"] => {
  if (cardToken === null) {
    return "none";
  }

  return decryptCardToken(cardToken, userId) === NEW_CARD ? "new" : "old";
};

const payWith = async (row: RenewingOptions | null, autoRenew: boolean) => {
  const stand = await createOrderStand(ids);
  const { onSale, clock } = stand;
  const email = newEmail();
  const opened = await openOrder(stand, { email, autoRenew });
  const buyer = await createAccount(ids, { email });
  const oldPrice = await createTestPrice(onSale.product.id, { autoRenew: true });

  if (row !== null) {
    clock.set(STARTED_AT);
    await createRenewingSubscription(
      { ...stand, buyer, onSale: { ...onSale, price: oldPrice } },
      row,
    );
  }

  clock.set(after(PAID_AT, 2 * MS_PER_MINUTE));
  payInvoice(opened.invoice, PAID_AT, autoRenew ? storedCardOf(opened.order.id, NEW_CARD) : null);
  await tellOrder(stand, opened);

  const transactions = await listTransactions(buyer.id);
  const subscription = await readSubscriptionTo(buyer.id, onSale);

  if (subscription === null) {
    throw new Error("the payment left no subscription");
  }

  return {
    kind: (await readPurchase(opened.order.id)).kind,
    payment: transactions.find(({ providerTxId }) => providerTxId === opened.invoice.providerRef),
    given: {
      endsAt: subscription.currentPeriodEnd,
      renews: subscription.autoRenew && subscription.canceledAt === null,
      isCanceled: subscription.canceledAt !== null,
      card: cardOf(subscription, buyer.id),
      price: subscription.priceId === oldPrice.id ? "old" : "new",
    },
  };
};

const expectGiven = async (
  { row, kind }: Row,
  autoRenew: boolean,
  expected: Given,
): Promise<void> => {
  const paid = await payWith(row, autoRenew);
  const { startsAt, isCanceled = false, renews, card, price } = expected;

  expect(paid.payment).toMatchObject({
    periodStart: startsAt,
    periodEnd: fourWeeksAfter(startsAt),
  });
  expect(paid.given).toMatchObject({ endsAt: fourWeeksAfter(startsAt), renews, isCanceled, card });

  if (!isCanceled) {
    expect(paid.given.price).toBe(price);
  }

  expect(paid.kind).toBe(kind);
};

describe("what an order paid for one period gives to an athlete who has", () => {
  it.each(NAMED_ROWS)("%s", async (_state, row) => {
    await expectGiven(row, false, row.oneOff);
  });
});

describe("what an auto-renewing order gives to an athlete who has", () => {
  it.each(NAMED_ROWS)("%s", async (_state, row) => {
    await expectGiven(row, true, row.renewing);
  });
});
