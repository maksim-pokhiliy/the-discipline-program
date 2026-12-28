import { afterAll, describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestPrice,
} from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { cleanupRaw } from "../../test/helpers";
import {
  createAppliedPurchase,
  listLiveEnrollments,
  listTransactions,
  PAID_AT,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { listPurchases } from "../../test/storefront-fixtures";

const GRANTED = {
  kind: "answered",
  answer: { pageUrl: null, expiresAt: null, alreadyPaid: [] },
};

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const makeItsPriceFree = async ({ onSale }: PurchaseStand): Promise<string> => {
  await cleanupRaw.price.update({ where: { id: onSale.price.id }, data: { amountCents: 0 } });

  return onSale.price.id;
};

const addAFreePrice = async ({ onSale }: PurchaseStand): Promise<string> => {
  const { id } = await createTestPrice(onSale.product.id, { amountCents: 0 });

  return id;
};

const WAYS_TO_BE_FREE: [name: string, makeFree: (stand: PurchaseStand) => Promise<string>][] = [
  ["the price he paid became 0", makeItsPriceFree],
  ["another price of it is 0", addAFreePrice],
];

const startFree = async (
  deliveredAt: Date | null,
  makeFree: (stand: PurchaseStand) => Promise<string>,
) => {
  const stand = await createPurchaseStand(ids);

  stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));

  const applied = await createAppliedPurchase(stand, { purchase: { deliveredAt } });
  const priceId = await makeFree(stand);
  const outcome = await outcomeOf(stand.api.start(stand.buyer.id, { priceId, autoRenew: false }));

  return { stand, applied, outcome };
};

describe("a start of a product that is free now, by an athlete who paid for it", () => {
  it.each(WAYS_TO_BE_FREE)(
    "delivers what he paid for and answers as granted when %s",
    async (_name, makeFree) => {
      const { stand, applied, outcome } = await startFree(null, makeFree);
      const { buyer, onSale, payment } = stand;

      expect(outcome).toEqual(GRANTED);
      expect(await listPurchases(buyer.id)).toMatchObject([
        { id: applied.purchase.id, stage: "PAID", deliveredAt: expect.any(Date) },
      ]);
      expect(await listLiveEnrollments(buyer.id)).toMatchObject([
        { planId: onSale.plans[0]?.id, subscriptionId: applied.subscription.id },
      ]);
      expect(await listTransactions(buyer.id)).toEqual([applied.transaction]);
      expect(await readSubscriptionTo(buyer.id, onSale)).toEqual(applied.subscription);
      expect(payment.calls).toEqual([]);
    },
  );

  it("is refused when his purchase was delivered", async () => {
    const { stand, outcome } = await startFree(PAID_AT, makeItsPriceFree);

    expect(outcome).toMatchObject({
      kind: "refused",
      code: "NOT_FOR_SALE",
      details: { reason: "FREE_ALREADY_USED" },
    });
    expect(await listPurchases(stand.buyer.id)).toHaveLength(1);
  });
});
