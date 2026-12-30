import { afterAll, describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestPrice,
} from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import {
  changeProduct,
  createInGrace,
  endOfGraceOf,
  HARMLESS_CHANGES,
  OWN_TERMS,
} from "../../test/grace-fixtures";
import { MS_PER_DAY, type PurchaseStand } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { createTestPurchase, listPurchases } from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const start = ({ api, buyer, onSale }: PurchaseStand, autoRenew = false, priceId?: string) =>
  outcomeOf(api.start(buyer.id, { priceId: priceId ?? onSale.price.id, autoRenew }));

const openPagesOf = async ({ buyer }: PurchaseStand) =>
  (await listPurchases(buyer.id)).filter(({ stage }) => stage === "OPEN");

const OPENED = { kind: "answered", answer: { pageUrl: expect.any(String), alreadyPaid: [] } };

const FORMS = [
  { form: "auto-renewing", autoRenew: true },
  { form: "one-period", autoRenew: false },
];

const CASES = HARMLESS_CHANGES.flatMap((change) => FORMS.map((form) => ({ ...change, ...form })));

describe("a new card in the grace", () => {
  it.each(CASES)(
    "is charged his own terms in the $form form after $name",
    async ({ delivery, change, autoRenew }) => {
      const subscriber = await createInGrace(ids, { delivery });
      const { stand } = subscriber;

      await change(subscriber);

      expect(await start(stand, autoRenew)).toMatchObject(OPENED);

      const pages = await openPagesOf(stand);

      expect(pages).toMatchObject([
        { ...OWN_TERMS, priceId: stand.onSale.price.id, kind: "PAY_NOW", autoRenew },
      ]);
      expect(stand.payment.invoiceAt(pages[0]?.pageUrl ?? null).input).toMatchObject({
        amountCents: OWN_TERMS.amountCents,
        currency: OWN_TERMS.currency,
        storeCard: autoRenew ? { walletId: stand.buyer.id } : null,
      });
    },
  );

  it("is charged the terms of the latest paid auto-renewing purchase and of no other", async () => {
    const { stand, purchase } = await createInGrace(ids);
    const { buyer, onSale } = stand;
    const daysAfterIt = (days: number): Date => after(purchase.createdAt, days * MS_PER_DAY);
    const paidOn = (day: Date) => ({ stage: "PAID", deliveredAt: day }) as const;

    await createTestPurchase(buyer.id, onSale, daysAfterIt(-28), {
      ...paidOn(daysAfterIt(-28)),
      autoRenew: true,
      amountCents: 70_000,
    });
    await createTestPurchase(buyer.id, onSale, daysAfterIt(1), {
      ...paidOn(daysAfterIt(1)),
      amountCents: 80_000,
    });
    await createTestPurchase(buyer.id, onSale, daysAfterIt(2), {
      stage: "CLOSED",
      autoRenew: true,
      amountCents: 110_000,
    });

    expect(await start(stand)).toMatchObject(OPENED);
    expect(await openPagesOf(stand)).toMatchObject([OWN_TERMS]);
  });

  it("is charged his own terms when he asks by another price of the product", async () => {
    const { stand } = await createInGrace(ids);
    const { product, price } = stand.onSale;
    const other = await createTestPrice(product.id, { amountCents: 155_500 });

    expect(await start(stand, true, other.id)).toMatchObject(OPENED);
    expect(await openPagesOf(stand)).toMatchObject([{ ...OWN_TERMS, priceId: price.id }]);
  });

  it("is charged his own terms in the last millisecond of the grace", async () => {
    const { stand, subscription } = await createInGrace(ids);

    stand.clock.set(after(endOfGraceOf(subscription), -1));

    expect(await start(stand)).toMatchObject(OPENED);
    expect(await openPagesOf(stand)).toMatchObject([{ ...OWN_TERMS, kind: "PAY_NOW" }]);
  });
});

describe("a new card outside his own terms", () => {
  it("is charged today's price from the end of the grace on", async () => {
    const { stand, subscription } = await createInGrace(ids);

    stand.clock.set(endOfGraceOf(subscription));

    expect(await start(stand)).toMatchObject(OPENED);
    expect(await openPagesOf(stand)).toMatchObject([
      { amountCents: stand.onSale.price.amountCents, kind: "NEW" },
    ]);
  });

  it("is refused off sale from the end of the grace on", async () => {
    const subscriber = await createInGrace(ids);
    const { stand, subscription } = subscriber;

    await changeProduct({ isActive: false })(subscriber);
    stand.clock.set(endOfGraceOf(subscription));

    expect(await start(stand)).toMatchObject({
      kind: "refused",
      code: "NOT_FOR_SALE",
      details: { reason: "PRODUCT_INACTIVE" },
    });
  });

  it("is charged today's price in the grace of a row without sold terms", async () => {
    const { stand } = await createInGrace(ids, { purchase: { autoRenew: false } });

    expect(await start(stand)).toMatchObject(OPENED);
    expect(await openPagesOf(stand)).toMatchObject([
      { amountCents: stand.onSale.price.amountCents, kind: "PAY_NOW" },
    ]);
  });

  it("is refused off sale in the grace of a row without sold terms", async () => {
    const subscriber = await createInGrace(ids, { purchase: { autoRenew: false } });

    await changeProduct({ isActive: false })(subscriber);

    expect(await start(subscriber.stand)).toMatchObject({
      kind: "refused",
      code: "NOT_FOR_SALE",
      details: { reason: "PRODUCT_INACTIVE" },
    });
  });
});
