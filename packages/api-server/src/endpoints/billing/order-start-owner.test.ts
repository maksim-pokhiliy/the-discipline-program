import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import {
  type HeadCoachSlot,
  releaseHeadCoachSlot,
  takeHeadCoachSlot,
} from "../../test/head-coach-slot";
import {
  cleanupOrderFixtures,
  createAccount,
  createHolder,
  createOrderStand,
  findAccount,
  listLinksOf,
  listOrdersFor,
  listPurchasesFor,
  newEmail,
  PASSWORD_HASH,
} from "../../test/order-fixtures";
import { PLATFORM_URL, requestOf } from "../../test/order-flows";
import { listEmailsOf } from "../../test/owed-email-fixtures";
import { createRenewingSubscription } from "../../test/renewal-fixtures";
import { createProductOnSale } from "../../test/storefront-fixtures";

const ROLES = ["ATHLETE", "COACH", "HEAD_COACH", "ADMIN"] as const;
const STAFF_ROLES = ["COACH", "HEAD_COACH", "ADMIN"] as const;

const ids = createBillingFixtureIds();

let slot: HeadCoachSlot | undefined;

beforeAll(async () => {
  slot = await takeHeadCoachSlot();
});

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

afterAll(async () => {
  if (slot !== undefined) {
    await releaseHeadCoachSlot(slot);
  }
});

describe("a start for an address that has a password", () => {
  it.each(ROLES)("sends its holder to sign in: %s", async (role) => {
    const stand = await createOrderStand(ids);
    const holder = await createHolder(ids, { role });
    const answer = await stand.orders.start(requestOf(stand, { email: holder.email }));
    const [order, ...others] = await listOrdersFor(stand);

    expect(answer).toEqual({
      outcome: "SIGN_IN",
      signInUrl: `${PLATFORM_URL}/athlete/checkout/${order?.id}?lang=en`,
    });
    expect(others).toEqual([]);
    expect(order).toMatchObject({
      stage: "SIGN_IN",
      email: holder.email,
      secretHash: null,
      providerRef: null,
      purchaseId: null,
    });
    expect(stand.payment.calls).toEqual([]);
    expect(await findAccount(holder.email)).toEqual(holder);
  });

  it("knows the address in another letter case and with spaces", async () => {
    const stand = await createOrderStand(ids);
    const holder = await createHolder(ids);
    const answer = await stand.orders.start(
      requestOf(stand, { email: ` ${holder.email.toUpperCase()}  ` }),
    );

    expect(answer).toMatchObject({ outcome: "SIGN_IN" });
    expect(stand.payment.calls).toEqual([]);
  });

  it("answers the same to one who already has the program and renews it", async () => {
    const stand = await createOrderStand(ids);
    const holder = await createHolder(ids);

    await createRenewingSubscription({ ...stand, buyer: holder }, { form: "running" });

    const answer = await stand.orders.start(requestOf(stand, { email: holder.email }));
    const [order] = await listOrdersFor(stand);

    expect(answer).toEqual({
      outcome: "SIGN_IN",
      signInUrl: `${PLATFORM_URL}/athlete/checkout/${order?.id}?lang=en`,
    });
    expect(await listEmailsOf(holder.id)).toEqual([]);
  });
});

const OUT_OF_REACH: [name: string, overrides: Parameters<typeof createAccount>[1]][] = [
  ...STAFF_ROLES.map((role): [string, Parameters<typeof createAccount>[1]] => [
    `${role} without a password`,
    { role },
  ]),
  ["a deleted athlete who still holds it", { deletedAt: new Date("2027-01-01T00:00:00.000Z") }],
  [
    "a deleted athlete with a password who still holds it",
    { deletedAt: new Date("2027-01-01T00:00:00.000Z"), password: PASSWORD_HASH },
  ],
];

describe("a start for an address that cannot buy by itself", () => {
  it.each(OUT_OF_REACH)("answers to write to us and does nothing: %s", async (_name, overrides) => {
    const stand = await createOrderStand(ids);
    const owner = await createAccount(ids, overrides);
    const answer = await stand.orders.start(requestOf(stand, { email: owner.email }));

    expect(answer).toEqual({ outcome: "WRITE_TO_US" });
    expect(await listOrdersFor(stand)).toEqual([]);
    expect(await listPurchasesFor(stand)).toEqual([]);
    expect(await listLinksOf(owner.id)).toEqual([]);
    expect(stand.payment.calls).toEqual([]);
  });
});

describe("a start of a price that is switched off", () => {
  it("is refused alike for every kind of address", async () => {
    const stand = await createOrderStand(
      ids,
      await createProductOnSale(ids, { price: { isActive: false } }),
    );
    const subscriber = await createAccount(ids);

    await createRenewingSubscription({ ...stand, buyer: subscriber }, { form: "running" });

    const emails = [
      subscriber.email,
      newEmail(),
      (await createAccount(ids)).email,
      (await createHolder(ids)).email,
      (await createAccount(ids, { role: "COACH" })).email,
    ];
    const outcomes: Awaited<ReturnType<typeof outcomeOf>>[] = [];

    for (const email of emails) {
      outcomes.push(await outcomeOf(stand.orders.start(requestOf(stand, { email }))));
    }

    expect(outcomes[0]).toMatchObject({
      kind: "refused",
      statusCode: 409,
      code: "NOT_FOR_SALE",
      details: { reason: "PRICE_INACTIVE" },
    });
    expect(new Set(outcomes.map((outcome) => JSON.stringify(outcome))).size).toBe(1);
    expect(await listOrdersFor(stand)).toEqual([]);
    expect(await listEmailsOf(subscriber.id)).toEqual([]);
  });
});
