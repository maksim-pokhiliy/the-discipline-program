import { afterAll, describe, expect, it } from "vitest";

import { type AthleteSubscription } from "@repo/contracts/billing/subscription";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import {
  type Change,
  changeProduct,
  CLOSED_PROGRAMS,
  createInGrace,
  endOfGraceOf,
  HARMLESS_CHANGES,
  OWN_TERMS,
} from "../../test/grace-fixtures";
import { cleanupRaw } from "../../test/helpers";
import {
  after,
  createRenewalRecord,
  createSecondCover,
  type Subscriber,
} from "../../test/renewal-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const listed = async ({ stand, subscription }: Subscriber): Promise<AthleteSubscription> => {
  const api = createBillingSubscriptionApi({ now: stand.clock.now });
  const { subscriptions } = await api.list(stand.buyer.id);
  const found = subscriptions.find(({ id }) => id === subscription.id);

  if (found === undefined) {
    throw new Error("the subscription is not in the list");
  }

  return found;
};

const cover: Change = ({ stand }) => createSecondCover(ids, stand);

const sellInDollars: Change = ({ purchase }) =>
  cleanupRaw.purchase.update({ where: { id: purchase.id }, data: { currency: "USD" } });

describe("the current price in the grace", () => {
  it.each(HARMLESS_CHANGES)(
    "is his own terms, which he can pay, after $name",
    async ({ delivery, change }) => {
      const subscriber = await createInGrace(ids, { delivery });

      await change(subscriber);

      expect(await listed(subscriber)).toMatchObject({
        currentPrice: {
          ...OWN_TERMS,
          id: subscriber.stand.onSale.price.id,
          isAutoRenewOffered: true,
        },
        canPay: true,
      });
    },
  );

  it("is his own terms until the end of the grace and today's price from it on", async () => {
    const subscriber = await createInGrace(ids);
    const { stand, subscription } = subscriber;
    const end = endOfGraceOf(subscription);

    stand.clock.set(after(end, -1));

    const before = await listed(subscriber);

    stand.clock.set(end);

    const atTheEnd = await listed(subscriber);

    expect([before.currentPrice?.amountCents, atTheEnd.currentPrice?.amountCents]).toEqual([
      OWN_TERMS.amountCents,
      stand.onSale.price.amountCents,
    ]);
  });
});

describe("canPay in the grace", () => {
  it.each([
    ...CLOSED_PROGRAMS,
    { name: "another subscription covers every plan", delivery: "JOIN" as const, change: cover },
    { name: "his own terms are in dollars", delivery: "JOIN" as const, change: sellInDollars },
  ])("turns false when $name", async ({ delivery, change }) => {
    const subscriber = await createInGrace(ids, { delivery });
    const before = await listed(subscriber);

    await change(subscriber);

    const changed = await listed(subscriber);

    expect([before.canPay, changed.canPay]).toEqual([true, false]);
  });

  it("says nothing of a charge at the bank, for a product off sale", async () => {
    const subscriber = await createInGrace(ids);

    await changeProduct({ isActive: false })(subscriber);
    await createRenewalRecord(subscriber.stand, { purchase: { startedBy: "RUN" } });

    expect(await listed(subscriber)).toMatchObject({ canPay: true });
  });
});
