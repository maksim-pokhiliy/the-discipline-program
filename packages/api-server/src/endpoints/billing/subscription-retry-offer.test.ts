import { afterAll, describe, expect, it } from "vitest";

import { type AthleteSubscription } from "@repo/contracts/billing/subscription";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import {
  addDeclinedAttempts,
  addOwnAttempt,
  type Change,
  changePrice,
  changeProduct,
  changeRow,
  CLOSED_PROGRAMS,
  createInGrace,
  endOfGraceOf,
} from "../../test/grace-fixtures";
import { cleanupRaw } from "../../test/helpers";
import { CARD_TOKEN, createInvoicedPurchase } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE, PURCHASE_NOW } from "../../test/purchase-stand";
import { after, createRenewalRecord, type Subscriber } from "../../test/renewal-fixtures";
import { readSubscription } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const PAGE_URL = "https://pay.monobank.test/synthetic-confirmation";
const NEXT_WEEK = after(PURCHASE_NOW, 7 * MS_PER_DAY);

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const apiOf = ({ stand }: Subscriber) => createBillingSubscriptionApi({ now: stand.clock.now });

const listed = async (subscriber: Subscriber): Promise<AthleteSubscription> => {
  const { subscriptions } = await apiOf(subscriber).list(subscriber.stand.buyer.id);
  const [subscription] = subscriptions;

  if (subscription === undefined) {
    throw new Error("the list is empty");
  }

  return subscription;
};

const isOffered = async (subscriber: Subscriber): Promise<boolean> =>
  (await listed(subscriber)).canRetryCharge;

const offerOf = async (
  subscriber: Subscriber,
): Promise<Pick<AthleteSubscription, "canRetryCharge" | "retriesLeft">> => {
  const { canRetryCharge, retriesLeft } = await listed(subscriber);

  return { canRetryCharge, retriesLeft };
};

const openConfirmation = (subscriber: Subscriber, endsAt: Date) =>
  addOwnAttempt(subscriber, {
    providerRef: `test-invoice-${crypto.randomUUID()}`,
    purchase: { pageUrl: PAGE_URL, expiresAt: endsAt },
  });

const forgetSoldTerms: Change = ({ purchase }) =>
  cleanupRaw.purchase.update({ where: { id: purchase.id }, data: { autoRenew: false } });

type Case = [name: string, change: Change];

const OFFERED: Case[] = [
  ["nothing was tried yet", async () => undefined],
  ["four of his attempts were declined", (subscriber) => addDeclinedAttempts(subscriber, 4)],
  ["the product is off sale", changeProduct({ isActive: false })],
  ["the price is inactive", changePrice({ isActive: false })],
  ["his page still waits", (subscriber) => openConfirmation(subscriber, after(PURCHASE_NOW, 1))],
  ["the hour of his page is over", (subscriber) => openConfirmation(subscriber, PURCHASE_NOW)],
  [
    "a page of a new card is open",
    ({ stand }) => createInvoicedPurchase(stand, { kind: "PAY_NOW" }),
  ],
];

const TAKEN_AWAY: Case[] = [
  ["the row has no card", changeRow({ cardToken: null })],
  ["the row does not renew", changeRow({ autoRenew: false })],
  ["no paid auto-renewing purchase is behind the row", forgetSoldTerms],
  ["his fifth attempt was declined", (subscriber) => addDeclinedAttempts(subscriber, 5)],
  [
    "a charge of the run is at the bank",
    ({ stand }) => createRenewalRecord(stand, { purchase: { startedBy: "RUN" } }),
  ],
  ["his own attempt has no answer yet", (subscriber) => addOwnAttempt(subscriber)],
  [
    "his own attempt is in doubt",
    (subscriber) => addOwnAttempt(subscriber, { stage: "UNCONFIRMED", ageMs: MS_PER_HOUR }),
  ],
];

const OTHER_STATES: Case[] = [
  [
    "is before the end of its period",
    changeRow({ status: "ACTIVE", currentPeriodEnd: NEXT_WEEK, graceEndsAt: null }),
  ],
  ["is due and not charged yet", changeRow({ status: "ACTIVE", graceEndsAt: null })],
  ["is cancelled", changeRow({ status: "CANCELED", graceEndsAt: null, canceledAt: PURCHASE_NOW })],
  ["is expired", changeRow({ status: "EXPIRED", graceEndsAt: null, endedAt: PURCHASE_NOW })],
  [
    "comes to the end of its grace",
    async ({ stand, subscription }) => stand.clock.set(endOfGraceOf(subscription)),
  ],
];

describe("canRetryCharge in the grace", () => {
  it.each(OFFERED)("is true when %s", async (_name, change) => {
    const subscriber = await createInGrace(ids);

    await change(subscriber);

    expect(await isOffered(subscriber)).toBe(true);
  });

  it.each(TAKEN_AWAY)("turns false when %s", async (_name, change) => {
    const subscriber = await createInGrace(ids);
    const before = await isOffered(subscriber);

    await change(subscriber);

    expect([before, await isOffered(subscriber)]).toEqual([true, false]);
  });

  it.each(CLOSED_PROGRAMS)("turns false when $name", async ({ delivery, change }) => {
    const subscriber = await createInGrace(ids, { delivery });
    const before = await isOffered(subscriber);

    await change(subscriber);

    expect([before, await isOffered(subscriber)]).toEqual([true, false]);
  });
});

describe("a page past its hour that nobody has closed yet", () => {
  it.each([
    {
      declined: 0,
      before: { canRetryCharge: true, retriesLeft: 5 },
      atTheEnd: { canRetryCharge: true, retriesLeft: 4 },
    },
    {
      declined: 4,
      before: { canRetryCharge: true, retriesLeft: 1 },
      atTheEnd: { canRetryCharge: false, retriesLeft: 0 },
    },
  ])(
    "counts as a declined attempt from its stored end and not before, beside $declined others",
    async ({ declined, before, atTheEnd }) => {
      const subscriber = await createInGrace(ids);
      const { clock } = subscriber.stand;
      const endsAt = after(PURCHASE_NOW, MS_PER_MINUTE);

      await addDeclinedAttempts(subscriber, declined);
      await openConfirmation(subscriber, endsAt);

      clock.set(after(endsAt, -1));

      const offerBefore = await offerOf(subscriber);

      clock.set(endsAt);

      expect({ before: offerBefore, atTheEnd: await offerOf(subscriber) }).toEqual({
        before,
        atTheEnd,
      });
    },
  );
});

describe("a retry outside the grace", () => {
  it.each(OTHER_STATES)("is no longer offered when the row %s", async (_name, change) => {
    const subscriber = await createInGrace(ids);
    const before = await offerOf(subscriber);

    await change(subscriber);

    expect([before, await offerOf(subscriber)]).toEqual([
      { canRetryCharge: true, retriesLeft: 5 },
      { canRetryCharge: false, retriesLeft: 0 },
    ]);
  });

  it("is gone from the answer of cancel, which tells today's price again", async () => {
    const subscriber = await createInGrace(ids);
    const { stand, subscription } = subscriber;
    const { canRetryCharge, retriesLeft, currentPrice } = await listed(subscriber);
    const canceled = await apiOf(subscriber).cancel(stand.buyer.id, subscription.id);

    expect([
      { canRetryCharge, retriesLeft, amountCents: currentPrice?.amountCents },
      {
        canRetryCharge: canceled.canRetryCharge,
        retriesLeft: canceled.retriesLeft,
        amountCents: canceled.currentPrice?.amountCents,
      },
    ]).toEqual([
      { canRetryCharge: true, retriesLeft: 5, amountCents: 90_000 },
      { canRetryCharge: false, retriesLeft: 0, amountCents: stand.onSale.price.amountCents },
    ]);
  });
});

describe("a retry that is offered", () => {
  it("tells neither the card nor an invoice nor the address of the page", async () => {
    const subscriber = await createInGrace(ids);
    const { stand, subscription, purchase } = subscriber;
    const attempt = await openConfirmation(subscriber, after(PURCHASE_NOW, MS_PER_HOUR));
    const { cardToken } = await readSubscription(subscription.id);
    const answer = await apiOf(subscriber).list(stand.buyer.id);
    const told = JSON.stringify(answer);
    const secrets = [cardToken, CARD_TOKEN, PAGE_URL, attempt.providerRef, purchase.providerRef];

    expect(secrets).not.toContain(null);
    expect({
      isOffered: answer.subscriptions[0]?.canRetryCharge,
      leaked: secrets.filter((secret) => secret !== null && told.includes(secret)),
    }).toEqual({ isOffered: true, leaked: [] });
  });
});
