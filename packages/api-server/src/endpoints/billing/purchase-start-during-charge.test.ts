import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { MS_PER_HOUR, MS_PER_SECOND, type PurchaseStand } from "../../test/purchase-stand";
import {
  createInvoicedRenewal,
  createRenewalRecord,
  createSubscriber,
} from "../../test/renewal-fixtures";
import {
  createPlanOnSale,
  createProductOnSale,
  type ProductOnSale,
  readPurchase,
} from "../../test/storefront-fixtures";

const PROCESSING = { kind: "refused", code: "PAYMENT_PROCESSING", statusCode: 409 };

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createWiderProduct = async ({ onSale }: PurchaseStand): Promise<ProductOnSale> =>
  createProductOnSale(ids, { plans: [...onSale.plans, await createPlanOnSale(ids)] });

const start = ({ api, buyer }: PurchaseStand, { price }: ProductOnSale) =>
  outcomeOf(api.start(buyer.id, { priceId: price.id, autoRenew: false }));

const PRODUCTS: [name: string, productOf: (stand: PurchaseStand) => Promise<ProductOnSale>][] = [
  ["the product that is being charged", async ({ onSale }) => onSale],
  ["a product that shares a plan with it", createWiderProduct],
];

const AGES: [name: string, ageMs: number][] = [
  ["a second old", MS_PER_SECOND],
  ["31 seconds old", 31 * MS_PER_SECOND],
  ["23 hours old", 23 * MS_PER_HOUR],
];

const BLOCKED_CASES = PRODUCTS.flatMap(([product, productOf]) =>
  AGES.map(([age, ageMs]) => ({ product, productOf, age, ageMs })),
);

describe("a start while a charge has no outcome", () => {
  it.each(BLOCKED_CASES)(
    "of $product is told that the payment is processing, the charge $age",
    async ({ productOf, ageMs }) => {
      const { stand } = await createSubscriber(ids, { form: "in-grace" });
      const charge = await createRenewalRecord(stand, { ageMs });

      expect(await start(stand, await productOf(stand))).toMatchObject(PROCESSING);
      expect(await readPurchase(charge.id)).toEqual(charge);
      expect(stand.payment.countCalls("createPurchase")).toBe(0);
    },
  );

  it("of an unrelated product opens its page", async () => {
    const { stand } = await createSubscriber(ids, { form: "in-grace" });
    const charge = await createRenewalRecord(stand);

    expect(await start(stand, await createProductOnSale(ids))).toMatchObject({
      kind: "answered",
      answer: { pageUrl: expect.any(String) },
    });
    expect(await readPurchase(charge.id)).toEqual(charge);
  });
});

const ENDED_CASES = PRODUCTS.flatMap(([product, productOf]) =>
  (["CLOSED", "UNCONFIRMED", "PAID"] as const).map((stage) => ({ product, productOf, stage })),
);

describe("a start after a charge that is no longer open", () => {
  it.each(ENDED_CASES)("of $product opens its page: $stage", async ({ productOf, stage }) => {
    const { stand } = await createSubscriber(ids, { form: "in-grace" });

    await createInvoicedRenewal(stand, {
      stage,
      ageMs: MS_PER_HOUR,
      purchase: { deliveredAt: stage === "PAID" ? stand.clock.now() : null },
    });

    expect(await start(stand, await productOf(stand))).toMatchObject({
      kind: "answered",
      answer: { pageUrl: expect.any(String) },
    });
  });
});
