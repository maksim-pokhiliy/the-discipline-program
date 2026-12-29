import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { addDeclinedAttempts, addOwnAttempt, createInGrace } from "../../test/grace-fixtures";
import { MS_PER_DAY } from "../../test/purchase-stand";
import {
  createRenewalRecord,
  createRenewingSubscription,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { createProductOnSale } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const retriesLeftOf = async ({ stand, subscription }: Subscriber): Promise<number | undefined> => {
  const api = createBillingSubscriptionApi({ now: stand.clock.now });
  const { subscriptions } = await api.list(stand.buyer.id);

  return subscriptions.find(({ id }) => id === subscription.id)?.retriesLeft;
};

type Attempt = NonNullable<Parameters<typeof addOwnAttempt>[1]>;

const closedWith = (failureCode: string | null): Attempt => ({ stage: "CLOSED", failureCode });

const COUNTED: [name: string, attempt: Attempt][] = [
  ["declined with a code of the bank", closedWith("51")],
  ["declined without a code", closedWith("NO_CODE")],
  ["left open on its page", closedWith("CHALLENGE")],
  ["left open and read as over", closedWith("CHALLENGE_OVER")],
];

const NOT_COUNTED: [name: string, attempt: Attempt][] = [
  ["a decline of the run", { ...closedWith("59"), purchase: { startedBy: "RUN" } }],
  [
    "a decline of a charge without a mark of who started it",
    { ...closedWith("59"), purchase: { startedBy: null } },
  ],
  ["a decline of the grace before", { ...closedWith("59"), ageMs: 28 * MS_PER_DAY }],
  ["a refusal of the token, 401", closedWith("HTTP_401")],
  ["a refusal of the token, 403", closedWith("HTTP_403")],
  ["an unreadable card", closedWith("CARD_UNREADABLE")],
  ["a request refused before it left", closedWith("REQUEST_INVALID")],
  ["an attempt that the bank does not know", closedWith("NOT_FOUND")],
  ["a code that does not blame the card", closedWith("82")],
  ["an attempt without an answer", {}],
  ["an attempt in doubt", { stage: "UNCONFIRMED" }],
];

describe("retriesLeft in the grace", () => {
  it.each([
    [5, 0],
    [4, 1],
    [1, 4],
  ])("is %i after %i declined attempts of his own", async (left, declined) => {
    const subscriber = await createInGrace(ids);

    await addDeclinedAttempts(subscriber, declined);

    expect(await retriesLeftOf(subscriber)).toBe(left);
  });

  it("goes down to 0 with the fifth declined attempt", async () => {
    const subscriber = await createInGrace(ids);

    await addDeclinedAttempts(subscriber, 4);

    const before = await retriesLeftOf(subscriber);

    await addDeclinedAttempts(subscriber, 1);

    expect([before, await retriesLeftOf(subscriber)]).toEqual([1, 0]);
  });

  it.each(COUNTED)("is one less for an attempt %s", async (_name, attempt) => {
    const subscriber = await createInGrace(ids);

    await addDeclinedAttempts(subscriber, 1);
    await addOwnAttempt(subscriber, attempt);

    expect(await retriesLeftOf(subscriber)).toBe(3);
  });

  it.each(NOT_COUNTED)("is not less for %s", async (_name, attempt) => {
    const subscriber = await createInGrace(ids);

    await addDeclinedAttempts(subscriber, 1);
    await addOwnAttempt(subscriber, attempt);

    expect(await retriesLeftOf(subscriber)).toBe(4);
  });

  it("is each subscription's own", async () => {
    const subscriber = await createInGrace(ids);
    const { stand } = subscriber;
    const other = { ...stand, onSale: await createProductOnSale(ids) };

    await createRenewingSubscription(other, { form: "in-grace" });
    await createRenewalRecord(other, {
      stage: "CLOSED",
      failureCode: "59",
      purchase: { startedBy: "ATHLETE" },
    });

    expect(await retriesLeftOf(subscriber)).toBe(5);
  });
});
