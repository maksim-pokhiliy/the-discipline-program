import { type Subscription, type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { payCharges, readRow, runOf } from "../../test/billing-run-fixtures";
import {
  cleanupOrderFixtures,
  createAccount,
  createHolder,
  createOrderStand,
  fourWeeksAfter,
  newEmail,
  type OrderStand,
  setPassword,
} from "../../test/order-fixtures";
import {
  buyAsAthlete,
  buyAsStranger,
  openCheckout,
  openOrder,
  payOrder,
  payPage,
  startAsHolder,
  tellOrder,
} from "../../test/order-flows";
import { MS_PER_SECOND } from "../../test/purchase-stand";
import { after, createRenewingSubscription } from "../../test/renewal-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const LONGER = { periodCount: 12 };
const ONE_OFF = { autoRenew: false, cardToken: null };

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const standOf = (stand: OrderStand, buyer: User): OrderStand => ({ ...stand, buyer });

const termsOf = ({ currentPeriodEnd, autoRenew, status }: Subscription) => ({
  currentPeriodEnd,
  autoRenew,
  status,
});

const cancelFor = async (stand: OrderStand): Promise<void> => {
  const { id } = await readRow(stand);

  await createBillingSubscriptionApi({ now: stand.clock.now }).cancel(stand.buyer.id, id);
};

type Later = [name: string, autoRenew: boolean, act: (ofOwner: OrderStand) => Promise<unknown>];

const LATER: Later[] = [
  [
    "he buys it again for longer, to renew",
    false,
    async (ofOwner) => {
      await setPassword(ofOwner.buyer.id);
      await buyAsAthlete(ofOwner, { ...LONGER, autoRenew: true });
    },
  ],
  [
    "he buys more of what renews",
    true,
    async (ofOwner) => {
      await setPassword(ofOwner.buyer.id);
      await buyAsAthlete(ofOwner, LONGER);
    },
  ],
  [
    "he cancels the renewal",
    true,
    async (ofOwner) => {
      await setPassword(ofOwner.buyer.id);
      await cancelFor(ofOwner);
    },
  ],
  [
    "a second order that renews is paid, without a password",
    false,
    (ofOwner) => buyAsStranger(ofOwner, { email: ofOwner.buyer.email, autoRenew: true }),
  ],
];

describe("the access told by the secret of an order paid without a sign-in", () => {
  it.each(LATER)("is the same after %s", async (_name, autoRenew, act) => {
    const stand = await createOrderStand(ids);
    const { secret, account } = await buyAsStranger(stand, { autoRenew });
    const endsAt = fourWeeksAfter(stand.clock.now());
    const ofOwner = standOf(stand, account);
    const before = termsOf(await readRow(ofOwner));

    await act(ofOwner);

    expect(await stand.orders.readStatus(secret)).toMatchObject({
      state: "RECEIVED",
      access: { endsAt, nextChargeAt: autoRenew ? endsAt : null },
    });
    expect(termsOf(await readRow(ofOwner))).not.toEqual(before);
  });

  it("is the same after the password is set and a second order, opened before, is paid", async () => {
    const stand = await createOrderStand(ids);
    const email = newEmail();
    const second = await openOrder(stand, { email, autoRenew: true });
    const { secret, account } = await buyAsStranger(stand, { email });
    const endsAt = fourWeeksAfter(stand.clock.now());

    await setPassword(account.id);
    await payOrder(stand, second);

    expect(await stand.orders.readStatus(secret)).toMatchObject({
      access: { endsAt, nextChargeAt: null },
      account: { hasPassword: true },
    });
    expect(await stand.orders.readStatus(second.secret)).toMatchObject({
      state: "RECEIVED",
      access: null,
    });
  });

  it.each([
    ["with a password", true],
    ["without one", false],
  ])("ends where that payment ended after a renewal: %s", async (_name, hasPassword) => {
    const stand = await createOrderStand(ids);
    const { secret, account } = await buyAsStranger(stand, { autoRenew: true });
    const endsAt = fourWeeksAfter(stand.clock.now());
    const ofOwner = standOf(stand, account);

    if (hasPassword) {
      await setPassword(account.id);
    }

    payCharges(ofOwner);
    stand.clock.set(after(endsAt, MS_PER_SECOND));
    await runOf(ofOwner);

    expect(await stand.orders.readStatus(secret)).toMatchObject({
      state: "RECEIVED",
      access: { endsAt, nextChargeAt: null },
    });
    expect((await readRow(ofOwner)).currentPeriodEnd).toEqual(
      hasPassword ? fourWeeksAfter(endsAt) : endsAt,
    );
  });

  it("tells the next charge until its instant and not after it", async () => {
    const stand = await createOrderStand(ids);
    const { secret } = await buyAsStranger(stand, { autoRenew: true });
    const endsAt = fourWeeksAfter(stand.clock.now());

    stand.clock.set(after(endsAt, MS_PER_SECOND));
    expect(await stand.orders.readStatus(secret)).toMatchObject({
      access: { endsAt, nextChargeAt: null },
    });

    stand.clock.set(after(endsAt, -MS_PER_SECOND));
    expect(await stand.orders.readStatus(secret)).toMatchObject({
      access: { endsAt, nextChargeAt: endsAt },
    });
  });

  it("stays untold when the time was added, whatever the owner buys later", async () => {
    const stand = await createOrderStand(ids);
    const buyer = await createAccount(ids);
    const opened = await openOrder(stand, { email: buyer.email });
    const ofOwner = standOf(stand, buyer);

    await createRenewingSubscription(ofOwner, { form: "running", subscription: ONE_OFF });
    await payOrder(stand, opened);
    await setPassword(buyer.id);
    await buyAsAthlete(ofOwner, { ...LONGER, autoRenew: true });

    expect(await stand.orders.readStatus(opened.secret)).toMatchObject({
      state: "RECEIVED",
      access: null,
    });
  });
});

describe("the access told by the secret of an account holder's order", () => {
  it("is his subscription as it stands: longer after he buys more, without a charge after he cancels", async () => {
    const stand = await createOrderStand(ids);
    const holder = await createHolder(ids);
    const ofHolder = standOf(stand, holder);
    const opened = await openCheckout(
      stand,
      await startAsHolder(stand, holder, { autoRenew: true }),
    );

    payPage(stand, opened);
    await tellOrder(stand, opened);
    await buyAsAthlete(ofHolder, LONGER);

    const { currentPeriodEnd: endsAt } = await readRow(ofHolder);

    expect(endsAt > fourWeeksAfter(stand.clock.now())).toBe(true);
    expect(await stand.orders.readStatus(opened.secret)).toMatchObject({
      state: "RECEIVED",
      access: { endsAt, nextChargeAt: endsAt },
    });

    await cancelFor(ofHolder);

    expect(await stand.orders.readStatus(opened.secret)).toMatchObject({
      access: { endsAt, nextChargeAt: null },
    });
  });
});
