import { type Prisma, type Subscription } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestPrice,
} from "../../test/billing-helpers";
import { invoiceStateOf, payInvoice } from "../../test/fake-payment";
import {
  CARD_TOKEN,
  createInvoicedPurchase,
  PAID_AT,
  readSubscriptionTo,
  storedCardOf,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_MINUTE,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { createPaidSubscription } from "../../test/storefront-fixtures";

import { decryptCardToken, encryptCardToken } from "./card-token-cipher";
import { recordPayment } from "./payment-record";

const EARLIER_CARD_TOKEN = "synthetic-card-token-00";

type RowBefore = Partial<Omit<Prisma.SubscriptionUncheckedCreateInput, "userId" | "productId">>;

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const daysFromPayment = (days: number): Date => new Date(PAID_AT.getTime() + days * MS_PER_DAY);

const OPEN_ROW: RowBefore = {
  currentPeriodStart: daysFromPayment(-18),
  currentPeriodEnd: daysFromPayment(10),
};
const OVER_ROW: RowBefore = {
  currentPeriodStart: daysFromPayment(-29),
  currentPeriodEnd: daysFromPayment(-1),
};

const ONE_OFF_ROW: RowBefore = { ...OPEN_ROW, status: "ACTIVE", autoRenew: false };
const RENEWING_ROW: RowBefore = { ...OPEN_ROW, status: "ACTIVE", autoRenew: true };
const CANCELED_ROW: RowBefore = { ...OPEN_ROW, status: "CANCELED", autoRenew: true };

const TAKEN_OVER_ROWS: [name: string, row: RowBefore][] = [
  ["a paid one-off row", ONE_OFF_ROW],
  [
    "a past-due row in its grace",
    { ...OVER_ROW, status: "PAST_DUE", autoRenew: true, graceEndsAt: daysFromPayment(1) },
  ],
  [
    "an expired row",
    { ...OVER_ROW, status: "EXPIRED", autoRenew: false, endedAt: daysFromPayment(-1) },
  ],
  [
    "a row cancelled before the payment",
    { ...CANCELED_ROW, canceledAt: new Date(PAID_AT.getTime() - 1) },
  ],
  ["a row granted by hand", { ...ONE_OFF_ROW, provider: "MANUAL", priceId: null }],
  ["a free row", { ...ONE_OFF_ROW, provider: "FREE" }],
];

const FORMS: [name: string, autoRenew: boolean][] = [
  ["a one-off purchase", false],
  ["an auto-renewing purchase", true],
];

const crossed = TAKEN_OVER_ROWS.flatMap(([rowName, row]) =>
  FORMS.map(([formName, autoRenew]): [string, string, RowBefore, boolean] => [
    formName,
    rowName,
    row,
    autoRenew,
  ]),
);

const createRow = async (
  { buyer, onSale }: PurchaseStand,
  row: RowBefore,
): Promise<Subscription> => {
  const earlierPrice = await createTestPrice(onSale.product.id, { amountCents: 99_000 });

  return createPaidSubscription(buyer.id, onSale, {
    priceId: earlierPrice.id,
    cardToken: encryptCardToken(EARLIER_CARD_TOKEN, buyer.id),
    ...row,
  });
};

const payFor = async (
  stand: PurchaseStand,
  autoRenew: boolean,
  storedCard = autoRenew ? storedCardOf(stand.buyer.id) : null,
): Promise<Subscription | null> => {
  const { purchase, invoice } = await createInvoicedPurchase(stand, { autoRenew });

  payInvoice(invoice, PAID_AT, storedCard);
  await recordPayment({
    purchaseId: purchase.id,
    state: invoiceStateOf(invoice),
    now: new Date(PAID_AT.getTime() + MS_PER_MINUTE),
  });

  return readSubscriptionTo(stand.buyer.id, stand.onSale);
};

const openCard = (row: Subscription | null, userId: string): string | null =>
  typeof row?.cardToken === "string" ? decryptCardToken(row.cardToken, userId) : null;

describe("a payment that takes a row over", () => {
  it.each(crossed)("of %s over %s", async (_formName, _rowName, before, autoRenew) => {
    const stand = await createPurchaseStand(ids);

    await createRow(stand, before);

    const after = await payFor(stand, autoRenew);

    expect(after).toMatchObject({
      status: "ACTIVE",
      provider: "MONOBANK",
      priceId: stand.onSale.price.id,
      autoRenew,
    });
    expect(openCard(after, stand.buyer.id)).toBe(autoRenew ? CARD_TOKEN : null);
  });
});

describe("a payment over a row that renews itself", () => {
  it("of a one-off purchase leaves its provider, price, form and card", async () => {
    const stand = await createPurchaseStand(ids);
    const { provider, priceId, cardToken, currentPeriodEnd } = await createRow(stand, RENEWING_ROW);
    const after = await payFor(stand, false);

    expect(after?.currentPeriodEnd).not.toEqual(currentPeriodEnd);
    expect(after).toMatchObject({
      status: "ACTIVE",
      provider,
      priceId,
      autoRenew: true,
      cardToken,
    });
  });

  it("of an auto-renewing purchase takes its price and the new card", async () => {
    const stand = await createPurchaseStand(ids);

    await createRow(stand, RENEWING_ROW);

    const after = await payFor(stand, true);

    expect(after).toMatchObject({
      status: "ACTIVE",
      provider: "MONOBANK",
      priceId: stand.onSale.price.id,
      autoRenew: true,
    });
    expect(openCard(after, stand.buyer.id)).toBe(CARD_TOKEN);
  });

  it("of an auto-renewing purchase without a card keeps the earlier card", async () => {
    const stand = await createPurchaseStand(ids);
    const { cardToken } = await createRow(stand, RENEWING_ROW);

    expect(await payFor(stand, true, null)).toMatchObject({
      priceId: stand.onSale.price.id,
      autoRenew: true,
      cardToken,
    });
  });
});

describe("a payment over a row cancelled since", () => {
  it.each([
    ["at the payment's instant, one-off", 0, false],
    ["at the payment's instant, auto-renewing", 0, true],
    ["a millisecond after it, one-off", 1, false],
    ["a millisecond after it, auto-renewing", 1, true],
  ])("%s, keeps the form of the row and no card", async (_name, delayMs, autoRenew) => {
    const stand = await createPurchaseStand(ids);
    const canceledAt = new Date(PAID_AT.getTime() + delayMs);

    await createRow(stand, { ...CANCELED_ROW, autoRenew: !autoRenew, canceledAt });

    expect(await payFor(stand, autoRenew)).toMatchObject({
      status: "CANCELED",
      canceledAt,
      provider: "MONOBANK",
      priceId: stand.onSale.price.id,
      autoRenew: !autoRenew,
      cardToken: null,
    });
  });
});

const GRANTED_ROWS: [name: string, row: RowBefore][] = [
  ["granted by hand", { provider: "MANUAL", priceId: null }],
  ["free", { provider: "FREE" }],
];

const grantedInBothForms = GRANTED_ROWS.flatMap(([rowName, row]) =>
  FORMS.map(([formName, autoRenew]): [string, string, RowBefore, boolean] => [
    formName,
    rowName,
    row,
    autoRenew,
  ]),
);

describe("a payment over a row that nobody paid for", () => {
  it.each(grantedInBothForms)(
    "of %s keeps it renewing and makes it a paid one when it is %s and renews itself",
    async (_formName, _rowName, row, autoRenew) => {
      const stand = await createPurchaseStand(ids);

      await createRow(stand, { ...RENEWING_ROW, ...row, cardToken: null });

      const after = await payFor(stand, autoRenew);

      expect(after).toMatchObject({
        status: "ACTIVE",
        provider: "MONOBANK",
        priceId: stand.onSale.price.id,
        autoRenew: true,
      });
      expect(openCard(after, stand.buyer.id)).toBe(autoRenew ? CARD_TOKEN : null);
    },
  );

  it.each(grantedInBothForms)(
    "of %s keeps its form and no card when it is %s and was cancelled since",
    async (_formName, _rowName, row, autoRenew) => {
      const stand = await createPurchaseStand(ids);

      await createRow(stand, {
        ...CANCELED_ROW,
        ...row,
        autoRenew: !autoRenew,
        canceledAt: PAID_AT,
      });

      expect(await payFor(stand, autoRenew)).toMatchObject({
        status: "CANCELED",
        canceledAt: PAID_AT,
        provider: "MONOBANK",
        priceId: stand.onSale.price.id,
        autoRenew: !autoRenew,
        cardToken: null,
      });
    },
  );
});
