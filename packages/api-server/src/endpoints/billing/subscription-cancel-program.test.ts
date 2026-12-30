import { type TrainingPlan } from "@prisma/client";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import {
  type AthleteSubscription,
  SubscriptionClosedReason,
  SubscriptionStatus,
} from "@repo/contracts/billing/subscription";

import { prisma } from "../../db/client";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { refundInvoice } from "../../test/fake-payment";
import { MS_PER_HOUR } from "../../test/purchase-stand";
import { createSecondCover, createSubscriber, type Subscriber } from "../../test/renewal-fixtures";
import { settleByRead } from "../../test/settlement-doors";
import { createPlanOnSale } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const apiOf = ({ stand }: Subscriber) => createBillingSubscriptionApi({ now: stand.clock.now });

const cancel = (subscriber: Subscriber) =>
  apiOf(subscriber).cancel(subscriber.stand.buyer.id, subscriber.subscription.id);

describe("the answer to a cancel, about the program", () => {
  it.each([
    ["the plan and no reason while the access lasts", "running", true, null],
    [
      "the plan and the cancel as the reason when it closes at once",
      "in-grace",
      false,
      SubscriptionClosedReason.CANCELED,
    ],
  ] as const)("tells %s", async (_name, form, isAccessOpen, closedReason) => {
    const subscriber = await createSubscriber(ids, { form });

    expect(await cancel(subscriber)).toMatchObject({
      isAccessOpen,
      closedReason,
      enrolledPlanIds: [subscriber.enrollments[0]?.planId],
    });
  });

  it("no longer holds a plan that the cancel moved to another subscription", async () => {
    const shared = await createPlanOnSale(ids);
    const own = await createPlanOnSale(ids);
    const subscriber = await createSubscriber(ids, {
      form: "running",
      onSale: { plans: [shared, own] },
    });
    const cover = await createSecondCover(
      ids,
      subscriber.stand,
      { autoRenew: true },
      { plans: [shared] },
    );

    const canceled = await cancel(subscriber);
    const { subscriptions } = await apiOf(subscriber).list(subscriber.stand.buyer.id);

    expect(canceled.enrolledPlanIds).toEqual([own.id]);
    expect(
      Object.fromEntries(subscriptions.map(({ id, enrolledPlanIds }) => [id, enrolledPlanIds])),
    ).toEqual({ [canceled.id]: [own.id], [cover.subscription.id]: [shared.id] });
  });
});

describe("the answer to a repeated cancel", () => {
  it.each(["running", "in-grace"] as const)(
    "is the first one again, with the plans that he still has through it, for a row that was %s",
    async (form) => {
      const shared = await createPlanOnSale(ids);
      const own = [await createPlanOnSale(ids), await createPlanOnSale(ids)];
      const subscriber = await createSubscriber(ids, {
        form,
        onSale: { plans: [shared, ...own] },
      });

      await createSecondCover(ids, subscriber.stand, {}, { plans: [shared] });

      const first = await cancel(subscriber);

      subscriber.stand.clock.advance(MS_PER_HOUR);

      expect(await cancel(subscriber)).toEqual({
        ...first,
        enrolledPlanIds: own.map(({ id }) => id).sort(),
      });
    },
  );
});

type RefundedRepeat = {
  answer: AthleteSubscription;
  first: AthleteSubscription;
  refundedAt: Date;
  own: TrainingPlan;
};

const repeatOverARefund = async (): Promise<RefundedRepeat> => {
  const shared = await createPlanOnSale(ids);
  const own = await createPlanOnSale(ids);
  const subscriber = await createSubscriber(ids, {
    form: "running",
    onSale: { plans: [shared, own] },
  });
  const { stand, invoice } = subscriber;
  const first = await cancel(subscriber);

  await createSecondCover(ids, stand, {}, { plans: [shared] });

  const reads = vi.spyOn(prisma.subscription, "findMany");

  await cancel(subscriber);

  const beforeTheRefund = reads.mock.settledResults[0];

  if (beforeTheRefund?.type !== "fulfilled") {
    throw new Error("the repeated cancel did not read his subscriptions");
  }

  const refundedAt = stand.clock.now();

  refundInvoice(invoice, refundedAt);
  await settleByRead(stand, subscriber);
  reads.mockClear();
  reads.mockResolvedValueOnce(beforeTheRefund.value);

  const answer = await cancel(subscriber);

  expect(reads).toHaveBeenCalled();

  return { answer, first, refundedAt, own };
};

describe("a full refund between the read of a repeated cancel and its check", () => {
  it("leaves the closed row in the answer", async () => {
    const { answer, first, refundedAt } = await repeatOverARefund();

    expect(answer).toMatchObject({
      status: SubscriptionStatus.EXPIRED,
      isAccessOpen: false,
      canceledAt: first.canceledAt,
      currentPeriodEnd: refundedAt,
    });
    expect(first).toMatchObject({ status: SubscriptionStatus.CANCELED, isAccessOpen: true });
  });

  it("leaves its reason and the plans that did not move away in the answer", async () => {
    const { answer, own } = await repeatOverARefund();

    expect(answer).toMatchObject({
      closedReason: SubscriptionClosedReason.CANCELED,
      enrolledPlanIds: [own.id],
    });
  });
});
