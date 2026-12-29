import { type Prisma } from "@prisma/client";
import { afterEach, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { holdTransaction, untilBlockedOrSettled } from "../../test/concurrency";
import { cleanupRaw } from "../../test/helpers";
import { MS_PER_DAY, MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import {
  after,
  createRenewalRecord,
  createSecondCover,
  createSubscriber,
  type RenewingOptions,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { readSubscription } from "../../test/storefront-fixtures";

import { endDueSubscriptions } from "./subscription-end";

const END = PURCHASE_NOW;
const TEN_DAYS_MS = 10 * MS_PER_DAY;

let ids = createBillingFixtureIds();

afterEach(async () => {
  await cleanupBillingFixtures(ids);
  ids = createBillingFixtureIds();
});

type EndCase = {
  name: string;
  row: RenewingOptions;
  dueAt: Date;
  written: Partial<Prisma.SubscriptionUncheckedCreateInput>;
};

const oneOff = (provider: "MONOBANK" | "MANUAL" | "FREE"): RenewingOptions => ({
  subscription: { provider, autoRenew: false, nextChargeAt: END },
});

const cancelledAt = (canceledAt: Date): RenewingOptions => ({
  form: "cancelled",
  endsAt: END,
  subscription: { canceledAt },
});

const CANCELED_BEFORE = after(END, -MS_PER_DAY);
const CANCELED_AFTER = after(END, MS_PER_HOUR);
const GRACE_END = after(END, MS_PER_HOUR);

const END_CASES: EndCase[] = [
  { name: "a paid one-off one", row: oneOff("MONOBANK"), dueAt: END, written: { endedAt: END } },
  { name: "one given by hand", row: oneOff("MANUAL"), dueAt: END, written: { endedAt: END } },
  { name: "one given free", row: oneOff("FREE"), dueAt: END, written: { endedAt: END } },
  {
    name: "one cancelled in its period",
    row: cancelledAt(CANCELED_BEFORE),
    dueAt: END,
    written: { endedAt: END, canceledAt: CANCELED_BEFORE },
  },
  {
    name: "one in its grace",
    row: { form: "in-grace", subscription: { graceEndsAt: GRACE_END } },
    dueAt: GRACE_END,
    written: { endedAt: GRACE_END },
  },
];

const LATE = [
  { when: "at that instant", lateMs: 0 },
  { when: "ten days late", lateMs: TEN_DAYS_MS },
];

const CLOSED = { status: "EXPIRED", cardToken: null, nextChargeAt: null } as const;

describe("the end of a subscription", () => {
  it.each(END_CASES.flatMap((ending) => LATE.map((late) => ({ ...ending, ...late }))))(
    "is written as the instant its access closed: $name, a run $when",
    async ({ row, dueAt, written, lateMs }) => {
      const { subscription } = await createSubscriber(ids, row);

      expect(await endDueSubscriptions(after(dueAt, lateMs))).toBe(1);
      expect(await readSubscription(subscription.id)).toMatchObject({ ...CLOSED, ...written });
    },
  );

  it("is the cancel when that came after the period", async () => {
    const { subscription } = await createSubscriber(ids, cancelledAt(CANCELED_AFTER));

    expect(await endDueSubscriptions(after(END, TEN_DAYS_MS))).toBe(1);
    expect(await readSubscription(subscription.id)).toMatchObject({
      ...CLOSED,
      endedAt: CANCELED_AFTER,
      canceledAt: CANCELED_AFTER,
    });
  });

  it.each(END_CASES)(
    "is not written a millisecond before that instant: $name",
    async ({ row, dueAt }) => {
      const { subscription } = await createSubscriber(ids, row);

      expect(await endDueSubscriptions(after(dueAt, -1))).toBe(0);
      expect(await readSubscription(subscription.id)).toEqual(subscription);
    },
  );

  it("is not written for a row that renews itself, however late the run", async () => {
    const { subscription } = await createSubscriber(ids);

    expect(await endDueSubscriptions(after(END, 9 * TEN_DAYS_MS))).toBe(0);
    expect(await readSubscription(subscription.id)).toEqual(subscription);
  });
});

const WAITING: [name: string, row: RenewingOptions, endedAt: Date][] = [
  ["in its grace", { form: "in-grace", subscription: { graceEndsAt: GRACE_END } }, GRACE_END],
  ["cancelled during the call", cancelledAt(CANCELED_AFTER), CANCELED_AFTER],
];

describe("a row whose charge has no outcome yet", () => {
  it.each(WAITING)(
    "ends in the first run after the charge failed: %s",
    async (_name, row, endedAt) => {
      const { stand, subscription } = await createSubscriber(ids, row);
      const { id } = await createRenewalRecord(stand);
      const runAt = after(END, 2 * MS_PER_HOUR);

      expect(await endDueSubscriptions(runAt)).toBe(0);
      expect(await readSubscription(subscription.id)).toEqual(subscription);

      await cleanupRaw.purchase.update({ where: { id }, data: { stage: "CLOSED" } });

      expect(await endDueSubscriptions(after(runAt, MS_PER_HOUR))).toBe(1);
      expect(await readSubscription(subscription.id)).toMatchObject({ ...CLOSED, endedAt });
    },
  );
});

const readEnrollment = ({ enrollments }: Subscriber) =>
  cleanupRaw.planEnrollment.findUniqueOrThrow({ where: { id: enrollments[0]?.id ?? "" } });

describe("the enrollment of a row that ends", () => {
  it.each(["JOIN", "COPY"] as const)("moves to another open cover: %s", async (delivery) => {
    const subscriber = await createSubscriber(ids, { ...oneOff("MONOBANK"), onSale: { delivery } });
    const cover = await createSecondCover(ids, subscriber.stand, {}, { delivery });

    expect(await endDueSubscriptions(END)).toBe(1);
    expect(await readEnrollment(subscriber)).toEqual({
      ...subscriber.enrollments[0],
      subscriptionId: cover.subscription.id,
      updatedAt: expect.any(Date),
    });
  });

  it("stays as it was when nothing else covers it", async () => {
    const subscriber = await createSubscriber(ids, oneOff("MONOBANK"));

    expect(await endDueSubscriptions(END)).toBe(1);
    expect(await readEnrollment(subscriber)).toEqual(subscriber.enrollments[0]);
  });
});

describe("a payment that lands while the end waits for the athlete's lock", () => {
  it("keeps the row open", async () => {
    const { stand, subscription } = await createSubscriber(ids, oneOff("MONOBANK"));
    const paidUntil = after(END, 28 * MS_PER_DAY);
    const payment = await holdTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing-purchase:${stand.buyer.id}`}))`;
      await tx.subscription.update({
        where: { id: subscription.id },
        data: { currentPeriodEnd: paidUntil },
      });
    });
    const ending = endDueSubscriptions(after(END, MS_PER_HOUR));

    try {
      await untilBlockedOrSettled("pg_advisory_xact_lock", ending);
    } finally {
      await payment.commit();
      await Promise.allSettled([ending]);
    }

    expect(await ending).toBe(0);
    expect(await readSubscription(subscription.id)).toMatchObject({
      status: "ACTIVE",
      currentPeriodEnd: paidUntil,
      endedAt: null,
    });
  });
});
