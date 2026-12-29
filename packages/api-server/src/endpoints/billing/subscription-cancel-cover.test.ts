import { type PlanDelivery, type PlanEnrollment, type Prisma } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestSubscribedEnrollment,
} from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { cleanupRaw } from "../../test/helpers";
import { holdAthleteLock } from "../../test/lock-waiters";
import { MS_PER_DAY, MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import {
  after,
  createSecondCover,
  createSubscriber,
  type RowForm,
  type SecondCover,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { createPlanOnSale, readSubscription } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

type RowOverrides = Partial<Prisma.SubscriptionUncheckedCreateInput>;
type Covered = { subscriber: Subscriber; cover: SecondCover };

const DAYS_TO_THE_END = 7;
const ROW_END = after(PURCHASE_NOW, DAYS_TO_THE_END * MS_PER_DAY);
const DAY_BEFORE_NOW = after(PURCHASE_NOW, -MS_PER_DAY);
const DELIVERIES: PlanDelivery[] = ["JOIN", "COPY"];

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createCovered = async (
  form: RowForm,
  coverRow: RowOverrides,
  delivery: PlanDelivery = "JOIN",
): Promise<Covered> => {
  const subscriber = await createSubscriber(ids, { form, onSale: { delivery } });

  return {
    subscriber,
    cover: await createSecondCover(ids, subscriber.stand, coverRow, { delivery }),
  };
};

const cancel = ({ stand, subscription }: Subscriber) =>
  createBillingSubscriptionApi({ now: stand.clock.now }).cancel(stand.buyer.id, subscription.id);

const readEnrollments = (athleteId: string): Promise<PlanEnrollment[]> =>
  cleanupRaw.planEnrollment.findMany({
    where: { athleteId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

type CoverCase = [name: string, form: RowForm, coverRow: RowOverrides];

const LATER_COVERS: CoverCase[] = [
  [
    "in its period, the other one ends a millisecond later",
    "running",
    { currentPeriodEnd: after(ROW_END, 1) },
  ],
  [
    "in its period, the other one ends earlier and renews",
    "running",
    { currentPeriodEnd: after(PURCHASE_NOW, MS_PER_HOUR), autoRenew: true },
  ],
  [
    "in its grace, the other one is open for an hour more",
    "in-grace",
    { currentPeriodEnd: after(PURCHASE_NOW, MS_PER_HOUR) },
  ],
];

const EARLIER_COVERS: CoverCase[] = [
  ["ends a millisecond earlier", "running", { currentPeriodEnd: after(ROW_END, -1) }],
  ["ends at the same instant", "running", { currentPeriodEnd: ROW_END }],
];

const CLOSED_COVERS: CoverCase[] = [
  [
    "expired",
    "in-grace",
    { status: "EXPIRED", currentPeriodEnd: DAY_BEFORE_NOW, endedAt: DAY_BEFORE_NOW },
  ],
  [
    "one-off and past its end, not written as expired yet",
    "in-grace",
    { currentPeriodEnd: DAY_BEFORE_NOW },
  ],
  [
    "cancelled and past its end",
    "in-grace",
    { status: "CANCELED", currentPeriodEnd: DAY_BEFORE_NOW, canceledAt: DAY_BEFORE_NOW },
  ],
  [
    "past its grace",
    "in-grace",
    {
      status: "PAST_DUE",
      autoRenew: true,
      currentPeriodEnd: after(PURCHASE_NOW, -3 * MS_PER_DAY),
      graceEndsAt: DAY_BEFORE_NOW,
    },
  ],
  [
    "refunded an hour ago",
    "in-grace",
    {
      status: "EXPIRED",
      currentPeriodEnd: after(PURCHASE_NOW, -MS_PER_HOUR),
      endedAt: after(PURCHASE_NOW, -MS_PER_HOUR),
    },
  ],
];

const byDelivery = (cases: CoverCase[]) =>
  DELIVERIES.flatMap((delivery) =>
    cases.map(([name, form, coverRow]) => ({ delivery, name, form, coverRow })),
  );

describe("a cancel of a row whose program another subscription covers too", () => {
  it.each(byDelivery(LATER_COVERS))(
    "moves the enrollment to it: $delivery, $name",
    async ({ delivery, form, coverRow }) => {
      const { subscriber, cover } = await createCovered(form, coverRow, delivery);

      await cancel(subscriber);

      expect(await readEnrollments(subscriber.stand.buyer.id)).toMatchObject([
        { id: subscriber.enrollments[0]?.id, subscriptionId: cover.subscription.id },
      ]);
      expect(await readSubscription(subscriber.subscription.id)).toMatchObject({
        status: "CANCELED",
        cardToken: null,
      });
    },
  );

  it.each(byDelivery(EARLIER_COVERS))(
    "leaves the enrollment when the other one $name: $delivery",
    async ({ delivery, form, coverRow }) => {
      const { subscriber } = await createCovered(form, coverRow, delivery);

      await cancel(subscriber);

      expect(await readEnrollments(subscriber.stand.buyer.id)).toEqual(subscriber.enrollments);
    },
  );

  it.each(CLOSED_COVERS)(
    "leaves the enrollment when the other one is %s",
    async (_name, form, coverRow) => {
      const { subscriber } = await createCovered(form, coverRow);

      await cancel(subscriber);

      expect(await readEnrollments(subscriber.stand.buyer.id)).toEqual(subscriber.enrollments);
    },
  );

  it("moves the live enrollment and neither a removed one nor one that no payment gave", async () => {
    const given = await createPlanOnSale(ids);
    const removedFrom = await createPlanOnSale(ids);
    const bought = await createPlanOnSale(ids);
    const subscriber = await createSubscriber(ids, {
      form: "running",
      onSale: { plans: [bought, removedFrom, given] },
    });
    const { id: userId } = subscriber.stand.buyer;
    const cover = await createSecondCover(ids, subscriber.stand, { autoRenew: true });

    await cleanupRaw.planEnrollment.updateMany({
      where: { athleteId: userId, planId: removedFrom.id },
      data: { status: "REMOVED", deletedAt: DAY_BEFORE_NOW },
    });
    await cleanupRaw.planEnrollment.updateMany({
      where: { athleteId: userId, planId: given.id },
      data: { subscriptionId: null },
    });

    const before = await readEnrollments(userId);

    await cancel(subscriber);

    expect(await readEnrollments(userId)).toEqual(
      before.map((enrollment) =>
        enrollment.planId === bought.id
          ? {
              ...enrollment,
              subscriptionId: cover.subscription.id,
              updatedAt: expect.any(Date),
            }
          : enrollment,
      ),
    );
  });

  it("does not take the subscription of another athlete for a cover", async () => {
    const subscriber = await createSubscriber(ids, { form: "running" });
    const other = await createSubscriber(ids, {
      form: "running",
      onSale: { plans: subscriber.stand.onSale.plans },
    });

    await cancel(subscriber);

    expect(await readEnrollments(subscriber.stand.buyer.id)).toEqual(subscriber.enrollments);
    expect(await readEnrollments(other.stand.buyer.id)).toEqual(other.enrollments);
  });
});

describe("a cancel of a row that shares no plan", () => {
  it("answers while another session holds the athlete's lock", async () => {
    const subscriber = await createSubscriber(ids, { form: "running" });
    const other = await createPlanOnSale(ids);

    await createSecondCover(ids, subscriber.stand, { autoRenew: true }, { plans: [other] });
    await createTestSubscribedEnrollment(
      other.id,
      subscriber.stand.buyer.id,
      other.creatorId,
      subscriber.subscription.id,
    );

    const held = await holdAthleteLock(subscriber.stand.buyer.id);

    try {
      expect(await outcomeOf(cancel(subscriber))).toMatchObject({
        kind: "answered",
        answer: { status: "CANCELED" },
      });
    } finally {
      await held.commit();
    }
  });
});
