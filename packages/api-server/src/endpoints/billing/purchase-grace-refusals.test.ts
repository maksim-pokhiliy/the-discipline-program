import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { changeProduct, CLOSED_PROGRAMS, createInGrace } from "../../test/grace-fixtures";
import { createSecondCover, type Subscriber } from "../../test/renewal-fixtures";
import { listPurchases } from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const start = ({ stand: { api, buyer, onSale } }: Subscriber) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: true }));

const expectNothingStarted = async ({ stand, purchase }: Subscriber): Promise<void> => {
  expect(await listPurchases(stand.buyer.id)).toEqual([purchase]);
  expect(stand.payment.countCalls("createPurchase")).toBe(0);
};

describe("a new card in the grace that is refused", () => {
  it.each(CLOSED_PROGRAMS)("names $reason when $name", async ({ delivery, change, reason }) => {
    const subscriber = await createInGrace(ids, { delivery });

    await change(subscriber);

    expect(await start(subscriber)).toMatchObject({
      kind: "refused",
      code: "NOT_FOR_SALE",
      statusCode: 409,
      details: { reason },
    });
    await expectNothingStarted(subscriber);
  });

  it("names the subscription that covers every plan of a product off sale", async () => {
    const subscriber = await createInGrace(ids);
    const cover = await createSecondCover(ids, subscriber.stand);

    await changeProduct({ isActive: false })(subscriber);

    expect(await start(subscriber)).toMatchObject({
      kind: "refused",
      code: "ALREADY_COVERED",
      statusCode: 409,
      details: { coveredBy: [{ subscriptionId: cover.subscription.id }] },
    });
    await expectNothingStarted(subscriber);
  });

  it("judges the currency of his own terms and not of the price", async () => {
    const subscriber = await createInGrace(ids, { purchase: { currency: "USD" } });

    expect(await start(subscriber)).toMatchObject({
      kind: "refused",
      code: "NOT_FOR_SALE",
      statusCode: 409,
      details: { reason: "CURRENCY_NOT_SUPPORTED" },
    });
    await expectNothingStarted(subscriber);
  });
});
