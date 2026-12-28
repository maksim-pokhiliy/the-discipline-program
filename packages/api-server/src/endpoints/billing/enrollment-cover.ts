import { type ProductPlan, type Subscription } from "@prisma/client";

import { type TxClient } from "../../db/tx";
import { linkEnrollment } from "../lms/plan-enrollment";

import { isEndingLater } from "./paid-period";
import {
  isSubscriptionOpen,
  subscriptionStateSelect,
  toSubscriptionState,
} from "./subscription-now";

type BoundPlan = Pick<ProductPlan, "planId" | "delivery">;

const hasPlan = (plans: BoundPlan[], { planId, delivery }: BoundPlan): boolean =>
  plans.some((plan) => plan.planId === planId && plan.delivery === delivery);

const readCovers = (tx: TxClient, userId: string) =>
  tx.subscription.findMany({
    where: { userId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      ...subscriptionStateSelect,
      id: true,
      product: { select: { plans: { select: { planId: true, delivery: true } } } },
    },
  });

type Cover = Awaited<ReturnType<typeof readCovers>>[number];

export const moveEnrollmentsToLaterCover = async (
  tx: TxClient,
  { id: subscriptionId, userId }: Pick<Subscription, "id" | "userId">,
  now: Date,
): Promise<void> => {
  const enrollments = await tx.planEnrollment.findMany({
    where: { athleteId: userId, subscriptionId, deletedAt: null },
    select: { id: true, planId: true, copiedFromPlanId: true },
  });
  const subscriptions = await readCovers(tx, userId);
  const closing = subscriptions.find(({ id }) => id === subscriptionId);
  const open = subscriptions.filter((subscription) => isSubscriptionOpen(subscription, now));

  if (closing === undefined) {
    return;
  }

  for (const { id, planId, copiedFromPlanId } of enrollments) {
    const bound: BoundPlan =
      copiedFromPlanId === null
        ? { planId, delivery: "JOIN" }
        : { planId: copiedFromPlanId, delivery: "COPY" };
    const latest: Cover = open
      .filter(({ product }) => hasPlan(product.plans, bound))
      .reduce(
        (best, cover) =>
          isEndingLater(toSubscriptionState(cover), toSubscriptionState(best)) ? cover : best,
        closing,
      );

    if (latest !== closing) {
      await linkEnrollment(tx, id, latest.id);
    }
  }
};
