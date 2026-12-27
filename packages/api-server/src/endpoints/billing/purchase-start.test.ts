import {
  BillingProvider,
  PlanDelivery,
  type Prisma,
  PurchaseStage,
  SubscriptionStatus,
} from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { formatPeriod, PeriodUnit } from "@repo/contracts/common";
import { PaymentsUnavailableError } from "@repo/errors";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestSubscription,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { cleanupRaw } from "../../test/helpers";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  createPaidSubscription,
  createPlanOnSale,
  createProductOnSale,
  createTestPurchase,
  listPurchases,
  type ProductOnSale,
} from "../../test/storefront-fixtures";
import { findTablesGrownSince, takeTableCensus } from "../../test/table-census";

import { createBillingPurchaseApi } from "./purchase";

const PLATFORM_URL = "http://localhost:3002";
const INVOICE_VALIDITY_SECONDS = 3_600;

const daysFromNow = (days: number): Date => new Date(PURCHASE_NOW.getTime() + days * MS_PER_DAY);

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

type SubscriptionForm = Pick<
  Prisma.SubscriptionUncheckedCreateInput,
  | "status"
  | "autoRenew"
  | "currentPeriodStart"
  | "currentPeriodEnd"
  | "graceEndsAt"
  | "canceledAt"
  | "endedAt"
>;

const LIVE_PERIOD = { currentPeriodStart: daysFromNow(-10), currentPeriodEnd: daysFromNow(18) };
const PAST_PERIOD = { currentPeriodStart: daysFromNow(-40), currentPeriodEnd: daysFromNow(-1) };

const RENEWING: SubscriptionForm = {
  status: SubscriptionStatus.ACTIVE,
  autoRenew: true,
  ...LIVE_PERIOD,
};
const ONE_OFF: SubscriptionForm = {
  status: SubscriptionStatus.ACTIVE,
  autoRenew: false,
  ...LIVE_PERIOD,
};
const LAPSED_ONE_OFF: SubscriptionForm = { ...ONE_OFF, ...PAST_PERIOD };
const CANCELED: SubscriptionForm = {
  status: SubscriptionStatus.CANCELED,
  autoRenew: true,
  ...LIVE_PERIOD,
  canceledAt: daysFromNow(-3),
};
const IN_GRACE: SubscriptionForm = {
  status: SubscriptionStatus.PAST_DUE,
  autoRenew: true,
  ...PAST_PERIOD,
  graceEndsAt: daysFromNow(1),
};
const EXPIRED: SubscriptionForm = {
  status: SubscriptionStatus.EXPIRED,
  autoRenew: false,
  ...PAST_PERIOD,
  endedAt: PAST_PERIOD.currentPeriodEnd,
};

const expectNothingStarted = async ({ buyer, payment }: PurchaseStand): Promise<void> => {
  expect(await listPurchases(buyer.id)).toEqual([]);
  expect(payment.calls).toEqual([]);
};

const paidPlan = (
  plan: { id: string; name: string },
  subscription: { id: string },
  { product }: Pick<ProductOnSale, "product">,
): Record<string, string> => ({
  planId: plan.id,
  planName: plan.name,
  subscriptionId: subscription.id,
  productId: product.id,
  productTitle: product.title,
});

describe("a first purchase", () => {
  it.each([
    ["auto-renewing", true],
    ["one-period", false],
  ])("answers the page of the %s form and records what was sold", async (_name, autoRenew) => {
    const onSale = await createProductOnSale(ids, {
      price: { amountCents: 98_700, periodCount: 3, periodUnit: "MONTH" },
    });
    const { api, payment, buyer } = await createPurchaseStand(ids, onSale);
    const expiresAt = new Date(PURCHASE_NOW.getTime() + MS_PER_HOUR);

    const answer = await api.start(buyer.id, { priceId: onSale.price.id, autoRenew });
    const [invoice] = payment.invoices;

    expect(payment.invoices).toHaveLength(1);
    expect(answer).toEqual({ pageUrl: invoice?.pageUrl, expiresAt, alreadyPaid: [] });

    const purchases = await listPurchases(buyer.id);

    expect(purchases).toHaveLength(1);
    expect(purchases[0]).toMatchObject({
      id: invoice?.input.reference,
      userId: buyer.id,
      productId: onSale.product.id,
      priceId: onSale.price.id,
      kind: "NEW",
      autoRenew,
      amountCents: 98_700,
      currency: "UAH",
      periodCount: 3,
      periodUnit: "MONTH",
      stage: "OPEN",
      providerRef: invoice?.providerRef,
      pageUrl: invoice?.pageUrl,
      expiresAt,
      createdAt: PURCHASE_NOW,
    });
  });

  it("writes no subscription, no transaction and no enrollment", async () => {
    const { api, buyer, onSale } = await createPurchaseStand(ids);

    await api.start(buyer.id, { priceId: onSale.price.id, autoRenew: true });

    expect({
      subscriptions: await cleanupRaw.subscription.count({ where: { userId: buyer.id } }),
      transactions: await cleanupRaw.transaction.count({ where: { userId: buyer.id } }),
      enrollments: await cleanupRaw.planEnrollment.count({ where: { athleteId: buyer.id } }),
    }).toEqual({ subscriptions: 0, transactions: 0, enrollments: 0 });
  });

  it.each([
    ["stores the card under the athlete's id for the auto-renewing form", true],
    ["stores no card for the one-period form", false],
  ])("%s and sends the stored terms", async (_name, autoRenew) => {
    const { api, payment, buyer, onSale } = await createPurchaseStand(ids);

    await api.start(buyer.id, { priceId: onSale.price.id, autoRenew });

    const [purchase] = await listPurchases(buyer.id);
    const [invoice] = payment.invoices;

    expect(invoice?.input).toEqual({
      amountCents: onSale.price.amountCents,
      currency: "UAH",
      reference: purchase?.id,
      description: expect.stringContaining(onSale.product.title),
      basketLine: { name: onSale.product.title, code: onSale.product.id },
      redirectUrl: `${PLATFORM_URL}/athlete/profile`,
      webhookUrl: `${PLATFORM_URL}/api/billing/monobank/webhook`,
      validitySeconds: INVOICE_VALIDITY_SECONDS,
      storeCard: autoRenew ? { walletId: buyer.id } : null,
    });
    expect(invoice?.input.description).toContain(
      formatPeriod({ periodCount: 4, periodUnit: PeriodUnit.WEEK }, "en"),
    );
  });
});

describe("what a purchase is, by his own subscription to the product", () => {
  it.each([
    ["an open one-off one from Monobank", BillingProvider.MONOBANK, ONE_OFF, "EXTENSION"],
    ["an open one-off one granted by hand", BillingProvider.MANUAL, ONE_OFF, "EXTENSION"],
    ["an open one-off one taken for free", BillingProvider.FREE, ONE_OFF, "EXTENSION"],
    ["a cancelled one that is still open", BillingProvider.MONOBANK, CANCELED, "EXTENSION"],
    ["one in its grace", BillingProvider.MONOBANK, IN_GRACE, "PAY_NOW"],
    ["a one-off one closed by the clock", BillingProvider.MONOBANK, LAPSED_ONE_OFF, "NEW"],
    ["an expired one", BillingProvider.MONOBANK, EXPIRED, "NEW"],
  ])("is recorded over %s", async (_name, provider, stored, kind) => {
    const { api, payment, buyer, onSale } = await createPurchaseStand(ids);
    const subscription = await createPaidSubscription(buyer.id, onSale, { ...stored, provider });

    const answer = await api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false });

    expect(await listPurchases(buyer.id)).toMatchObject([{ kind, stage: "OPEN" }]);
    expect(answer).toMatchObject({ pageUrl: payment.invoices[0]?.pageUrl, alreadyPaid: [] });
    expect(
      await cleanupRaw.subscription.findUniqueOrThrow({ where: { id: subscription.id } }),
    ).toEqual(subscription);
  });
});

describe("a purchase that is refused", () => {
  it("answers 404 for an unknown price", async () => {
    const stand = await createPurchaseStand(ids);
    const priceId = `c${crypto.randomUUID().replaceAll("-", "")}`;

    expect(
      await outcomeOf(stand.api.start(stand.buyer.id, { priceId, autoRenew: false })),
    ).toMatchObject({ kind: "refused", code: "NOT_FOUND", statusCode: 404 });
    await expectNothingStarted(stand);
  });

  it.each([
    ["before its period's end", RENEWING],
    ["past its period's end", { ...RENEWING, ...PAST_PERIOD }],
  ])("names the auto-renewing subscription he has, %s", async (_name, stored) => {
    const stand = await createPurchaseStand(ids);
    const { api, buyer, onSale } = stand;
    const subscription = await createPaidSubscription(buyer.id, onSale, stored);

    expect(
      await outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false })),
    ).toMatchObject({
      kind: "refused",
      code: "ALREADY_SUBSCRIBED",
      statusCode: 409,
      details: { subscriptionId: subscription.id },
    });
    await expectNothingStarted(stand);
  });

  it.each([
    [
      "the auto-renewing form the price does not offer",
      () => createProductOnSale(ids, { price: { autoRenew: false } }),
      "AUTO_RENEW_NOT_OFFERED",
    ],
    [
      "a soft-deleted product",
      () => createProductOnSale(ids, { product: { deletedAt: daysFromNow(-1) } }),
      "PRODUCT_INACTIVE",
    ],
    [
      "a product with a soft-deleted plan",
      async () =>
        createProductOnSale(ids, {
          plans: [await createPlanOnSale(ids, { deletedAt: daysFromNow(-1) })],
        }),
      "PLAN_NOT_DELIVERABLE",
    ],
    [
      "a product with an archived template",
      async () =>
        createProductOnSale(ids, {
          plans: [await createPlanOnSale(ids, { status: "ARCHIVED" })],
          delivery: PlanDelivery.COPY,
        }),
      "PLAN_NOT_DELIVERABLE",
    ],
    [
      "a price in another currency",
      () => createProductOnSale(ids, { price: { currency: "USD" } }),
      "CURRENCY_NOT_SUPPORTED",
    ],
  ])("says why it does not sell %s", async (_name, createNotForSale, reason) => {
    const stand = await createPurchaseStand(ids, await createNotForSale());
    const { api, buyer, onSale } = stand;

    expect(
      await outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: true })),
    ).toMatchObject({
      kind: "refused",
      code: "NOT_FOR_SALE",
      statusCode: 409,
      details: { reason },
    });
    await expectNothingStarted(stand);
  });

  it.each([
    ["on sale", {}],
    ["inactive", { isActive: false }],
    ["soft-deleted", { deletedAt: daysFromNow(-1) }],
  ])(
    "names the subscription that covers every plan, its product %s",
    async (_name, coveringProduct) => {
      const stand = await createPurchaseStand(ids);
      const { api, buyer, onSale } = stand;
      const [plan] = onSale.plans;
      const covering = await createProductOnSale(ids, {
        plans: onSale.plans,
        product: coveringProduct,
      });
      const subscription = await createPaidSubscription(buyer.id, covering, RENEWING);

      expect(plan).toBeDefined();
      expect(
        await outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false })),
      ).toMatchObject({
        kind: "refused",
        code: "ALREADY_COVERED",
        statusCode: 409,
        details: {
          coveredBy: [
            paidPlan({ id: plan?.id ?? "", name: plan?.name ?? "" }, subscription, covering),
          ],
        },
      });
      await expectNothingStarted(stand);
    },
  );

  it.each([
    ["an extension", ONE_OFF],
    ["a payment in the grace", IN_GRACE],
  ])("refuses %s too when another subscription covers every plan", async (_name, stored) => {
    const stand = await createPurchaseStand(ids);
    const { api, buyer, onSale } = stand;
    const covering = await createProductOnSale(ids, { plans: onSale.plans });

    await createPaidSubscription(buyer.id, onSale, stored);
    await createPaidSubscription(buyer.id, covering, RENEWING);

    expect(
      await outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false })),
    ).toMatchObject({ kind: "refused", code: "ALREADY_COVERED" });
    await expectNothingStarted(stand);
  });
});

describe("two refusals at once, in the order of the checks", () => {
  it("says he has it before it says that it is not for sale", async () => {
    const stand = await createPurchaseStand(
      ids,
      await createProductOnSale(ids, { product: { isActive: false } }),
    );
    const { api, buyer, onSale } = stand;

    await createPaidSubscription(buyer.id, onSale, RENEWING);

    expect(
      await outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false })),
    ).toMatchObject({ kind: "refused", code: "ALREADY_SUBSCRIBED" });
  });

  it("says that it is not for sale before it says that it is covered", async () => {
    const stand = await createPurchaseStand(
      ids,
      await createProductOnSale(ids, { price: { isActive: false } }),
    );
    const { api, buyer, onSale } = stand;
    const covering = await createProductOnSale(ids, { plans: onSale.plans });

    await createPaidSubscription(buyer.id, covering, RENEWING);

    expect(
      await outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false })),
    ).toMatchObject({
      kind: "refused",
      code: "NOT_FOR_SALE",
      details: { reason: "PRICE_INACTIVE" },
    });
  });

  it("says that it is covered before it says that another purchase is in the way", async () => {
    const stand = await createPurchaseStand(ids);
    const { api, buyer, onSale } = stand;
    const covering = await createProductOnSale(ids, { plans: onSale.plans });

    await createPaidSubscription(buyer.id, covering, RENEWING);
    await createTestPurchase(buyer.id, onSale, PURCHASE_NOW, { stage: PurchaseStage.CLAIMED });

    expect(
      await outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false })),
    ).toMatchObject({ kind: "refused", code: "ALREADY_COVERED" });
  });
});

describe("a purchase that adds at least one plan", () => {
  it("is sold and names what is already paid for", async () => {
    const paid = await createPlanOnSale(ids);
    const added = await createPlanOnSale(ids);
    const { api, payment, buyer, onSale } = await createPurchaseStand(
      ids,
      await createProductOnSale(ids, { plans: [paid, added] }),
    );
    const covering = await createProductOnSale(ids, { plans: [paid] });
    const subscription = await createPaidSubscription(buyer.id, covering, RENEWING);

    const answer = await api.start(buyer.id, { priceId: onSale.price.id, autoRenew: true });

    expect(answer.alreadyPaid).toEqual([paidPlan(paid, subscription, covering)]);
    expect(answer.pageUrl).toBe(payment.invoices[0]?.pageUrl);
    expect(await listPurchases(buyer.id)).toMatchObject([{ kind: "NEW", stage: "OPEN" }]);
  });

  it("is sold to an athlete whose only overlap was granted by hand", async () => {
    const { api, buyer, onSale } = await createPurchaseStand(ids);
    const granted = await createProductOnSale(ids, { plans: onSale.plans });

    await createTestSubscription(buyer.id, granted.product.id, ONE_OFF);

    const answer = await api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false });

    expect(answer.alreadyPaid).toEqual([]);
  });
});

describe("a purchase where payments are not configured", () => {
  it.each([
    ["a price on sale", false],
    ["an unknown price", true],
  ])("answers the typed 503 for %s and writes no row in any table", async (_name, isUnknown) => {
    const buyer = await createTrackedBuyer(ids);
    const onSale = await createProductOnSale(ids);
    const api = createBillingPurchaseApi({
      getPayment: () => {
        throw new PaymentsUnavailableError();
      },
      now: () => PURCHASE_NOW,
    });
    const before = await takeTableCensus();

    expect(
      await outcomeOf(
        api.start(buyer.id, {
          priceId: isUnknown ? `c${crypto.randomUUID().replaceAll("-", "")}` : onSale.price.id,
          autoRenew: false,
        }),
      ),
    ).toMatchObject({ kind: "refused", code: "PAYMENTS_UNAVAILABLE", statusCode: 503 });
    expect(await findTablesGrownSince(before)).toEqual([]);
  });
});
