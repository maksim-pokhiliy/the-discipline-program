import { type PlanDelivery, type Prisma } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestSubscribedEnrollment,
} from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import { MS_PER_DAY, PURCHASE_NOW } from "../../test/purchase-stand";
import {
  after,
  createSecondCover,
  createSubscriber,
  PERIOD_END,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { createPlanOnSale, listPurchases, readSubscription } from "../../test/storefront-fixtures";

import { claimRenewal } from "./renewal-claim";

const NOW = after(PURCHASE_NOW, 5 * 60_000);
const DELETED = { deletedAt: after(PURCHASE_NOW, -MS_PER_DAY) };
const ARCHIVED = { status: "ARCHIVED" } as const;
const REMOVED = { status: "REMOVED" } as const;

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const claim = ({ stand: { buyer, onSale } }: Subscriber) =>
  claimRenewal({ userId: buyer.id, productId: onSale.product.id, now: NOW });

type Change = (subscriber: Subscriber) => Promise<unknown>;
type ClosedCase = [name: string, delivery: PlanDelivery, change: Change];

const sourceIdOf = ({ stand }: Subscriber): string => stand.onSale.plans[0]?.id ?? "";

const givenIdOf = ({ enrollments }: Subscriber): string => enrollments[0]?.planId ?? "";

const changeProduct =
  (data: Prisma.ProductUpdateInput): Change =>
  ({ stand }) =>
    cleanupRaw.product.update({ where: { id: stand.onSale.product.id }, data });

const changeSource =
  (data: Prisma.TrainingPlanUpdateInput): Change =>
  (subscriber) =>
    cleanupRaw.trainingPlan.update({ where: { id: sourceIdOf(subscriber) }, data });

const changeGiven =
  (data: Prisma.TrainingPlanUpdateInput): Change =>
  (subscriber) =>
    cleanupRaw.trainingPlan.update({ where: { id: givenIdOf(subscriber) }, data });

const changeEnrollment =
  (data: Prisma.PlanEnrollmentUpdateInput): Change =>
  ({ enrollments }) =>
    cleanupRaw.planEnrollment.update({ where: { id: enrollments[0]?.id ?? "" }, data });

const neverDelivered: Change = ({ enrollments }) =>
  cleanupRaw.planEnrollment.deleteMany({ where: { id: { in: enrollments.map(({ id }) => id) } } });

const both =
  (first: Change, second: Change): Change =>
  async (subscriber) => {
    await first(subscriber);
    await second(subscriber);
  };

const enrollAgain: Change = async (subscriber) => {
  const { stand, subscription, enrollments } = subscriber;
  const [first] = enrollments;
  const isCopy = first?.copiedFromPlanId !== null;
  const plan = isCopy ? await createPlanOnSale(ids) : stand.onSale.plans[0];

  if (first === undefined || plan === undefined) {
    throw new Error("the subscriber has no program");
  }

  const { id } = await createTestSubscribedEnrollment(
    plan.id,
    stand.buyer.id,
    plan.creatorId,
    subscription.id,
  );

  await cleanupRaw.planEnrollment.update({
    where: { id },
    data: { copiedFromPlanId: first.copiedFromPlanId },
  });
  await cleanupRaw.planEnrollment.update({
    where: { id: first.id },
    data: { createdAt: after(first.createdAt, -MS_PER_DAY) },
  });
  await cleanupRaw.trainingPlan.updateMany({
    where: { id: first.planId, NOT: { id: plan.id } },
    data: { createdAt: after(first.createdAt, -MS_PER_DAY) },
  });
};

const deleteNewestCopy: Change = async ({ stand }) => {
  const { planId } = await cleanupRaw.planEnrollment.findFirstOrThrow({
    where: { athleteId: stand.buyer.id },
    orderBy: { createdAt: "desc" },
  });

  await cleanupRaw.trainingPlan.update({ where: { id: planId }, data: DELETED });
};

const CLOSED_CASES: ClosedCase[] = [
  ["the product is deleted", "JOIN", changeProduct(DELETED)],
  ["the product has no program", "JOIN", changeProduct({ plans: { deleteMany: {} } })],
  ["the plan he joined is archived", "JOIN", changeSource(ARCHIVED)],
  ["the plan he joined is deleted", "JOIN", changeSource(DELETED)],
  ["his copy is archived", "COPY", changeGiven(ARCHIVED)],
  ["his copy is deleted", "COPY", changeGiven(DELETED)],
  [
    "his copy is deleted with its enrollment",
    "COPY",
    both(changeGiven(DELETED), changeEnrollment({ ...REMOVED, ...DELETED })),
  ],
  [
    "his newest copy is deleted and an earlier one is not",
    "COPY",
    both(enrollAgain, deleteNewestCopy),
  ],
  [
    "he never got a copy and the template is archived",
    "COPY",
    both(neverDelivered, changeSource(ARCHIVED)),
  ],
  [
    "he never got a copy and the template is deleted",
    "COPY",
    both(neverDelivered, changeSource(DELETED)),
  ],
  ["the coach removed him from the plan", "JOIN", changeEnrollment(REMOVED)],
  ["his enrollment in the plan is deleted", "JOIN", changeEnrollment(DELETED)],
  ["the coach removed him from his copy", "COPY", changeEnrollment(REMOVED)],
  ["his enrollment in his copy is deleted", "COPY", changeEnrollment(DELETED)],
];

describe("a due row whose program is closed for good", () => {
  it.each(CLOSED_CASES)("ends at its end without a charge: %s", async (_name, delivery, change) => {
    const subscriber = await createSubscriber(ids, { onSale: { delivery } });

    await change(subscriber);

    expect(await claim(subscriber)).toEqual({ kind: "not-charged", reason: "CLOSED_FOR_GOOD" });
    expect(await readSubscription(subscriber.subscription.id)).toMatchObject({
      status: "EXPIRED",
      autoRenew: false,
      cardToken: null,
      endedAt: PERIOD_END,
      graceEndsAt: null,
    });
    expect(await listPurchases(subscriber.stand.buyer.id)).toEqual([subscriber.purchase]);
  });

  it("keeps the grace it is in and is not charged again", async () => {
    const subscriber = await createSubscriber(ids, { form: "in-grace" });
    const { subscription } = subscriber;

    await changeSource(ARCHIVED)(subscriber);

    expect(await claim(subscriber)).toEqual({ kind: "not-charged", reason: "CLOSED_FOR_GOOD" });
    expect(await readSubscription(subscription.id)).toMatchObject({
      status: "PAST_DUE",
      autoRenew: false,
      cardToken: null,
      graceEndsAt: subscription.graceEndsAt,
    });
    expect(await listPurchases(subscriber.stand.buyer.id)).toEqual([subscriber.purchase]);
  });

  it.each([["ARCHIVED", ARCHIVED] as const, ["deleted", DELETED] as const])(
    "is not charged when one of its two programs is %s, and the other one follows its cover",
    async (_name, data) => {
      const kept = await createPlanOnSale(ids);
      const closed = await createPlanOnSale(ids);
      const subscriber = await createSubscriber(ids, { onSale: { plans: [kept, closed] } });
      const { stand, subscription } = subscriber;
      const cover = await createSecondCover(ids, stand, {}, { plans: [kept] });

      await cleanupRaw.trainingPlan.update({ where: { id: closed.id }, data });

      expect(await claim(subscriber)).toEqual({ kind: "not-charged", reason: "CLOSED_FOR_GOOD" });
      expect(await readSubscription(subscription.id)).toMatchObject({
        status: "EXPIRED",
        autoRenew: false,
        cardToken: null,
      });

      const enrollments = await cleanupRaw.planEnrollment.findMany({
        where: { athleteId: stand.buyer.id },
      });
      const coverOf = (planId: string) =>
        enrollments.find((enrollment) => enrollment.planId === planId)?.subscriptionId;

      expect(coverOf(kept.id)).toBe(cover.subscription.id);
      expect(coverOf(closed.id)).toBe(subscription.id);
    },
  );
});

const CHARGED_CASES: ClosedCase[] = [
  ["the product is off sale", "JOIN", changeProduct({ isActive: false })],
  ["the plan is a draft", "JOIN", changeSource({ status: "DRAFT" })],
  ["the template of his copy is archived", "COPY", changeSource(ARCHIVED)],
  ["the template of his copy is deleted", "COPY", changeSource(DELETED)],
  ["his copy is a draft", "COPY", changeGiven({ status: "DRAFT" })],
  ["the coach paused him in the plan", "JOIN", changeEnrollment({ status: "PAUSED" })],
  ["the coach paused him in his copy", "COPY", changeEnrollment({ status: "PAUSED" })],
  ["the plan never reached him", "JOIN", neverDelivered],
  ["the copy never reached him", "COPY", neverDelivered],
  [
    "the coach removed him from the plan and took him back",
    "JOIN",
    both(changeEnrollment({ ...REMOVED, ...DELETED }), enrollAgain),
  ],
  [
    "an earlier copy is deleted and a newer one is his",
    "COPY",
    both(both(changeGiven(DELETED), changeEnrollment({ ...REMOVED, ...DELETED })), enrollAgain),
  ],
];

describe("a due row whose program goes on", () => {
  it.each(CHARGED_CASES)("is charged: %s", async (_name, delivery, change) => {
    const subscriber = await createSubscriber(ids, { onSale: { delivery } });

    await change(subscriber);

    expect(await claim(subscriber)).toMatchObject({ kind: "claimed" });
    expect(await readSubscription(subscriber.subscription.id)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      cardToken: subscriber.subscription.cardToken,
    });
  });
});

describe("a due row of a deleted athlete", () => {
  it("is not charged and loses its card and its auto-renewal", async () => {
    const subscriber = await createSubscriber(ids);
    const { stand, subscription } = subscriber;

    await cleanupRaw.user.update({ where: { id: stand.buyer.id }, data: DELETED });

    expect(await claim(subscriber)).toEqual({ kind: "not-charged", reason: "ATHLETE_DELETED" });
    expect(await readSubscription(subscription.id)).toMatchObject({
      autoRenew: false,
      cardToken: null,
    });
    expect(await listPurchases(stand.buyer.id)).toEqual([subscriber.purchase]);
  });
});
