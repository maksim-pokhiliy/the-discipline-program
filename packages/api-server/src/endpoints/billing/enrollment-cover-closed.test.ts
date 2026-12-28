import { type PlanEnrollment, type Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestSubscribedEnrollment,
} from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { MS_PER_DAY, MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import {
  after,
  createInvoicedRenewal,
  createSecondCover,
  createSubscriber,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { settleByRead } from "../../test/settlement-doors";
import { createPlanOnSale, readSubscription } from "../../test/storefront-fixtures";

import { endDueSubscriptions } from "./subscription-end";

type RowOverrides = Partial<Prisma.SubscriptionUncheckedCreateInput>;

const AN_HOUR_AGO = after(PURCHASE_NOW, -MS_PER_HOUR);
const TWO_HOURS_AGO = after(PURCHASE_NOW, -2 * MS_PER_HOUR);
const LAST_YEAR = new Date("2026-01-01T00:00:00.000Z");
const ENDED_AN_HOUR_AGO: RowOverrides = {
  status: "EXPIRED",
  currentPeriodEnd: AN_HOUR_AGO,
  endedAt: AN_HOUR_AGO,
};

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createEnded = (plans?: Subscriber["stand"]["onSale"]["plans"]): Promise<Subscriber> =>
  createSubscriber(ids, {
    endsAt: TWO_HOURS_AGO,
    subscription: { autoRenew: false },
    ...(plans === undefined ? {} : { onSale: { plans } }),
  });

const readEnrollments = ({ stand }: Subscriber): Promise<PlanEnrollment[]> =>
  cleanupRaw.planEnrollment.findMany({
    where: { athleteId: stand.buyer.id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

const deleteEnrollmentIn = async ({ stand }: Subscriber, planId: string): Promise<void> => {
  await cleanupRaw.planEnrollment.updateMany({
    where: { athleteId: stand.buyer.id, planId },
    data: { deletedAt: TWO_HOURS_AGO },
  });
};

const payRenewal = async ({ stand }: Subscriber): Promise<void> => {
  const charge = await createInvoicedRenewal(stand);

  payInvoice(charge.invoice, stand.clock.now());
  await settleByRead(stand, charge);
};

const movedTo = (subscriptionId: string, enrollment: PlanEnrollment) => ({
  ...enrollment,
  subscriptionId,
  updatedAt: expect.any(Date),
});

const CLOSED_LATER: [name: string, row: RowOverrides][] = [
  ["has expired", ENDED_AN_HOUR_AGO],
  ["is past its period", { currentPeriodEnd: AN_HOUR_AGO }],
  [
    "is past its grace",
    {
      status: "PAST_DUE",
      autoRenew: true,
      currentPeriodEnd: after(AN_HOUR_AGO, -2 * MS_PER_DAY),
      graceEndsAt: AN_HOUR_AGO,
    },
  ],
];

describe("the enrollments of a row that ends", () => {
  it.each(CLOSED_LATER)(
    "do not move to a subscription that closed later and %s",
    async (_name, row) => {
      const subscriber = await createEnded();

      await createSecondCover(ids, subscriber.stand, row);
      await endDueSubscriptions(PURCHASE_NOW);

      expect(await readSubscription(subscriber.subscription.id)).toMatchObject({
        status: "EXPIRED",
      });
      expect(await readEnrollments(subscriber)).toEqual(subscriber.enrollments);
    },
  );

  it("move to an open one without those that were deleted", async () => {
    const [live, deleted] = [await createPlanOnSale(ids), await createPlanOnSale(ids)];
    const subscriber = await createEnded([live, deleted]);
    const cover = await createSecondCover(ids, subscriber.stand);

    await deleteEnrollmentIn(subscriber, deleted.id);

    const before = await readEnrollments(subscriber);

    await endDueSubscriptions(PURCHASE_NOW);

    expect(await readEnrollments(subscriber)).toEqual(
      before.map((one) => (one.planId === live.id ? movedTo(cover.subscription.id, one) : one)),
    );
  });
});

describe("the enrollments of a renewal that is paid", () => {
  it("move from a closed row without those that were deleted", async () => {
    const [live, deleted] = [await createPlanOnSale(ids), await createPlanOnSale(ids)];
    const subscriber = await createSubscriber(ids, { onSale: { plans: [live, deleted] } });
    const closed = await createSecondCover(ids, subscriber.stand, ENDED_AN_HOUR_AGO);

    await cleanupRaw.planEnrollment.updateMany({
      where: { athleteId: subscriber.stand.buyer.id },
      data: { subscriptionId: closed.subscription.id },
    });
    await deleteEnrollmentIn(subscriber, deleted.id);

    const before = await readEnrollments(subscriber);

    await payRenewal(subscriber);

    expect(await readEnrollments(subscriber)).toEqual(
      before.map((one) =>
        one.planId === live.id ? movedTo(subscriber.subscription.id, one) : one,
      ),
    );
  });

  it("move although an earlier one in the same plan was deleted", async () => {
    const subscriber = await createSubscriber(ids);
    const { stand, subscription } = subscriber;
    const closed = await createSecondCover(ids, stand, ENDED_AN_HOUR_AGO);
    const [plan] = stand.onSale.plans;

    if (plan === undefined) {
      throw new Error("the product on sale has no plan");
    }

    await cleanupRaw.planEnrollment.updateMany({
      where: { athleteId: stand.buyer.id },
      data: { subscriptionId: closed.subscription.id, deletedAt: TWO_HOURS_AGO },
    });

    const live = await createTestSubscribedEnrollment(
      plan.id,
      stand.buyer.id,
      plan.creatorId,
      closed.subscription.id,
    );
    const before = await readEnrollments(subscriber);

    await payRenewal(subscriber);

    expect(await readEnrollments(subscriber)).toEqual(
      before.map((one) => (one.id === live.id ? movedTo(subscription.id, one) : one)),
    );
  });

  it("are looked for in the newest copy that was not deleted", async () => {
    const subscriber = await createSubscriber(ids, { onSale: { delivery: "COPY" } });
    const { stand, subscription, enrollments } = subscriber;
    const [deletedCopy] = enrollments;
    const closed = await createSecondCover(ids, stand, ENDED_AN_HOUR_AGO, { delivery: "COPY" });
    const olderCopy = await createPlanOnSale(ids, { createdAt: LAST_YEAR });

    if (deletedCopy === undefined) {
      throw new Error("the subscriber was not enrolled");
    }

    await createTestSubscribedEnrollment(
      olderCopy.id,
      stand.buyer.id,
      olderCopy.creatorId,
      closed.subscription.id,
    );
    await cleanupRaw.planEnrollment.updateMany({
      where: { athleteId: stand.buyer.id },
      data: {
        copiedFromPlanId: deletedCopy.copiedFromPlanId,
        subscriptionId: closed.subscription.id,
      },
    });
    await cleanupRaw.trainingPlan.update({
      where: { id: deletedCopy.planId },
      data: { deletedAt: TWO_HOURS_AGO },
    });

    const before = await readEnrollments(subscriber);

    await payRenewal(subscriber);

    expect(await readEnrollments(subscriber)).toEqual(
      before.map((one) => (one.planId === olderCopy.id ? movedTo(subscription.id, one) : one)),
    );
  });
});
