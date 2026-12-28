import { afterAll, describe, expect, it } from "vitest";

import { PaymentsUnavailableError } from "@repo/errors";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestPrice,
} from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  listCoachesOf,
  listLiveEnrollments,
  listTransactions,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { createProductOnSale, listPurchases } from "../../test/storefront-fixtures";

import { createBillingPurchaseApi } from "./purchase";

const PERIOD_END = new Date("2027-04-07T11:00:00.000Z");
const GRANTED = {
  kind: "answered",
  answer: { pageUrl: null, expiresAt: null, alreadyPaid: [] },
};

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createFreeStand = async (delivery: "JOIN" | "COPY" = "JOIN"): Promise<PurchaseStand> => {
  const stand = await createPurchaseStand(
    ids,
    await createProductOnSale(ids, { delivery, price: { amountCents: 0 } }),
  );

  return {
    ...stand,
    api: createBillingPurchaseApi({
      getPayment: () => {
        throw new PaymentsUnavailableError();
      },
      now: stand.clock.now,
    }),
  };
};

const start = ({ api, buyer, onSale }: PurchaseStand) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }));

describe("a free purchase", () => {
  it("is granted at once, without a page and without Monobank", async () => {
    const stand = await createFreeStand();

    expect(await start(stand)).toEqual(GRANTED);
    expect(stand.payment.calls).toEqual([]);
  });

  it("is recorded as a paid and delivered purchase of nothing", async () => {
    const stand = await createFreeStand();

    await start(stand);

    expect(await listPurchases(stand.buyer.id)).toMatchObject([
      {
        productId: stand.onSale.product.id,
        priceId: stand.onSale.price.id,
        kind: "NEW",
        stage: "PAID",
        autoRenew: false,
        amountCents: 0,
        deliveredAt: expect.any(Date),
      },
    ]);
  });

  it("opens a subscription that does not renew", async () => {
    const stand = await createFreeStand();

    await start(stand);

    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      provider: "FREE",
      priceId: stand.onSale.price.id,
      status: "ACTIVE",
      autoRenew: false,
      currentPeriodStart: PURCHASE_NOW,
      currentPeriodEnd: PERIOD_END,
      cardToken: null,
      graceEndsAt: null,
      canceledAt: null,
      endedAt: null,
    });
  });

  it("writes one transaction of nothing under the key of the athlete and the product", async () => {
    const stand = await createFreeStand();
    const { buyer, onSale } = stand;

    await start(stand);

    const [purchase] = await listPurchases(buyer.id);
    const subscription = await readSubscriptionTo(buyer.id, onSale);

    expect(await listTransactions(buyer.id)).toMatchObject([
      {
        subscriptionId: subscription?.id,
        provider: "FREE",
        kind: "ONE_OFF",
        status: "SUCCEEDED",
        amountCents: 0,
        providerTxId: purchase?.id,
        idempotencyKey: `free:${buyer.id}:${onSale.product.id}`,
        paidAt: PURCHASE_NOW,
        periodStart: PURCHASE_NOW,
        periodEnd: PERIOD_END,
      },
    ]);
  });

  it.each(["JOIN", "COPY"] as const)("gives the program and the coach: %s", async (delivery) => {
    const stand = await createFreeStand(delivery);
    const [plan] = stand.onSale.plans;

    await start(stand);

    const subscription = await readSubscriptionTo(stand.buyer.id, stand.onSale);

    expect(await listLiveEnrollments(stand.buyer.id)).toMatchObject([
      {
        status: "ACTIVE",
        subscriptionId: subscription?.id,
        enrolledById: plan?.creatorId,
        copiedFromPlanId: delivery === "COPY" ? plan?.id : null,
      },
    ]);
    expect(await listCoachesOf(stand.buyer.id)).toEqual([plan?.creatorId]);
  });

  it("leaves an enrollment that the coach made by hand without a subscription", async () => {
    const stand = await createFreeStand();
    const plan = stand.onSale.plans[0];
    const byHand = await cleanupRaw.planEnrollment.create({
      data: {
        planId: plan?.id ?? "",
        enrolledById: plan?.creatorId ?? "",
        athleteId: stand.buyer.id,
        boardedAt: PURCHASE_NOW,
      },
    });

    expect(await start(stand)).toEqual(GRANTED);
    expect(await listLiveEnrollments(stand.buyer.id)).toMatchObject([
      { id: byHand.id, subscriptionId: null },
    ]);
  });
});

describe("a paid purchase over a free row", () => {
  it("extends the row and makes it a paid one", async () => {
    const stand = await createFreeStand();

    await start(stand);

    const priced = await createTestPrice(stand.onSale.product.id, { amountCents: 120_000 });
    const paying = createBillingPurchaseApi({
      getPayment: () => stand.payment.port,
      now: stand.clock.now,
    });

    await paying.start(stand.buyer.id, { priceId: priced.id, autoRenew: false });

    const [invoice] = stand.payment.invoices;

    if (invoice === undefined) {
      throw new Error("the priced purchase opened no page");
    }

    payInvoice(invoice, new Date(PURCHASE_NOW.getTime() + 1));
    stand.clock.advance(MS_PER_DAY);
    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      provider: "MONOBANK",
      priceId: priced.id,
      status: "ACTIVE",
      currentPeriodStart: PURCHASE_NOW,
      currentPeriodEnd: new Date("2027-05-05T11:00:00.000Z"),
    });
  });
});
