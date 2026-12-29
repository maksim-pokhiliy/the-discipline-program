import {
  type BillingProvider,
  type Prisma,
  type Subscription,
  type TrainingPlan,
} from "@prisma/client";

import { InternalServerError } from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import { TX_BUDGET_BULK } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import { findOrThrow } from "../../utils";
import { assignAthleteToCoach } from "../iam/assignment-sync";
import { boardAthlete, findPersonalCopy, reactivateCopy } from "../lms/plan-enrollment";
import { copyPlanForAthlete } from "../lms/training-plan";

import { reportBillingProblem, throwServerError } from "./billing-report";
import { kyivDateOf } from "./kyiv-calendar";
import { isEndingLater } from "./paid-period";
import { findPaymentOf, lockAthletePurchases, PAYMENT_LOCK_WAIT_MS } from "./purchase-claim";
import { subscriptionStateSelect, toSubscriptionState } from "./subscription-now";

export type UndeliveredReason =
  | "PLAN_DELETED"
  | "PLAN_NOT_ACTIVE"
  | "PRODUCT_WITHOUT_PLANS"
  | "COACH_PROFILE_MISSING"
  | "ATHLETE_DELETED";

type Gap = { planId: string | null; reason: UndeliveredReason };

type Delivery = {
  athlete: { id: string; name: string | null };
  subscription: Subscription;
  provider: BillingProvider;
  isReopening: boolean;
  boardedOn: Date;
};

type PlanToBoard = { planId: string; copiedFromPlanId: string | null };

type DeliveredPurchase = { productId: string; gaps: Gap[] };

const purchaseToDeliverSelect = {
  id: true,
  userId: true,
  productId: true,
  providerRef: true,
  kind: true,
  autoRenew: true,
  deliveredAt: true,
  user: { select: { id: true, name: true, deletedAt: true } },
  product: {
    select: {
      plans: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { delivery: true, plan: true },
      },
    },
  },
} satisfies Prisma.PurchaseSelect;

type PurchaseToDeliver = Prisma.PurchaseGetPayload<{ select: typeof purchaseToDeliverSelect }>;
type BoundPlan = PurchaseToDeliver["product"]["plans"][number];

const readLiveEnrollment = (tx: TxClient, athleteId: string, planId: string) =>
  tx.planEnrollment.findFirst({
    where: { athleteId, planId, deletedAt: null },
    select: { subscription: { select: { id: true, ...subscriptionStateSelect } } },
  });

type LiveEnrollment = NonNullable<Awaited<ReturnType<typeof readLiveEnrollment>>>;

const subscriptionToLink = (
  { subscription, provider, isReopening }: Delivery,
  enrollment: LiveEnrollment | null,
): string | null => {
  if (enrollment === null) {
    return subscription.id;
  }

  const { subscription: linked } = enrollment;

  if (linked === null) {
    return isReopening && provider !== "FREE" ? subscription.id : null;
  }

  return isEndingLater(toSubscriptionState(subscription), toSubscriptionState(linked))
    ? subscription.id
    : null;
};

const joinPlan = async (
  tx: TxClient,
  { athlete }: Delivery,
  { id: planId, status, deletedAt }: TrainingPlan,
): Promise<PlanToBoard | UndeliveredReason> => {
  if (deletedAt === null && status === "ACTIVE") {
    return { planId, copiedFromPlanId: null };
  }

  if ((await readLiveEnrollment(tx, athlete.id, planId)) !== null) {
    return { planId, copiedFromPlanId: null };
  }

  return deletedAt === null ? "PLAN_NOT_ACTIVE" : "PLAN_DELETED";
};

const copyPlan = async (
  tx: TxClient,
  { athlete, boardedOn, isReopening }: Delivery,
  source: TrainingPlan,
): Promise<PlanToBoard | UndeliveredReason> => {
  const earlier = await findPersonalCopy(tx, { athleteId: athlete.id, sourcePlanId: source.id });

  if (earlier !== null) {
    if (isReopening) {
      await reactivateCopy(tx, earlier.planId);
    }

    return { ...earlier, copiedFromPlanId: source.id };
  }

  if (source.deletedAt !== null) {
    return "PLAN_DELETED";
  }

  const copy = await copyPlanForAthlete(tx, {
    sourcePlanId: source.id,
    name: athlete.name ? `${source.name} · ${athlete.name}` : source.name,
    boardedOn,
  });

  return { ...copy, copiedFromPlanId: source.id };
};

const deliverPlan = async (
  tx: TxClient,
  delivery: Delivery,
  { delivery: form, plan }: BoundPlan,
): Promise<Gap[]> => {
  const { athlete, boardedOn, isReopening } = delivery;
  const given = await (form === "JOIN" ? joinPlan : copyPlan)(tx, delivery, plan);

  if (typeof given === "string") {
    return [{ planId: plan.id, reason: given }];
  }

  const { creatorId } = plan;
  const enrollment = await readLiveEnrollment(tx, athlete.id, given.planId);

  await boardAthlete(tx, {
    ...given,
    athleteId: athlete.id,
    enrolledById: creatorId,
    boardedOn,
    isReopening,
    subscriptionId: subscriptionToLink(delivery, enrollment),
  });

  if (creatorId === athlete.id) {
    return [];
  }

  return (await assignAthleteToCoach(tx, athlete.id, creatorId)) === "assigned"
    ? []
    : [{ planId: plan.id, reason: "COACH_PROFILE_MISSING" }];
};

const readDelivery = async (
  tx: TxClient,
  purchase: PurchaseToDeliver,
  now: Date,
): Promise<Delivery> => {
  const { userId, productId } = purchase;
  const { provider, paidAt, periodStart } = await findOrThrow(
    findPaymentOf(tx, purchase),
    "Payment",
  );

  if (paidAt === null || periodStart === null) {
    throw new InternalServerError("A payment that bought no period has nothing to deliver", {
      purchaseId: purchase.id,
    });
  }

  return {
    athlete: purchase.user,
    subscription: await findOrThrow(
      tx.subscription.findUnique({ where: { userId_productId: { userId, productId } } }),
      "Subscription",
    ),
    provider,
    isReopening: periodStart.getTime() === paidAt.getTime(),
    boardedOn: kyivDateOf(now),
  };
};

const deliverProgram = async (
  tx: TxClient,
  purchase: PurchaseToDeliver,
  now: Date,
): Promise<Gap[]> => {
  if (purchase.user.deletedAt !== null) {
    return [{ planId: null, reason: "ATHLETE_DELETED" }];
  }

  const { plans } = purchase.product;
  const delivery = await readDelivery(tx, purchase, now);
  const gaps: Gap[] = plans.length === 0 ? [{ planId: null, reason: "PRODUCT_WITHOUT_PLANS" }] : [];

  for (const bound of plans) {
    gaps.push(...(await deliverPlan(tx, delivery, bound)));
  }

  return gaps;
};

const deliverInTx = async (
  tx: TxClient,
  purchaseId: string,
  now: Date,
): Promise<DeliveredPurchase | null> => {
  const where = { id: purchaseId };
  const { userId } = await findOrThrow(
    tx.purchase.findUnique({ where, select: { userId: true } }),
    "Purchase",
  );

  await lockAthletePurchases(tx, userId, PAYMENT_LOCK_WAIT_MS);

  const purchase = await findOrThrow(
    tx.purchase.findUnique({ where, select: purchaseToDeliverSelect }),
    "Purchase",
  );

  if (purchase.deliveredAt !== null) {
    return null;
  }

  const gaps = await deliverProgram(tx, purchase, now);

  await tx.purchase.update({ where, data: { deliveredAt: now } });

  return { productId: purchase.productId, gaps };
};

const reportGaps = (purchaseId: string, { productId, gaps }: DeliveredPurchase): void => {
  if (gaps.length === 0) {
    return;
  }

  const missing = gaps
    .map(({ planId, reason }) => (planId === null ? reason : `${planId}:${reason}`))
    .join(",");

  reportBillingProblem(
    "billing.delivery.incomplete",
    { purchaseId, productId, missing },
    new InternalServerError("A paid program could not be delivered in full"),
  );
};

export const deliverPurchase = async (purchaseId: string, now: Date): Promise<void> => {
  try {
    const delivered = await prisma.$transaction(
      (tx) => deliverInTx(tx, purchaseId, now),
      TX_BUDGET_BULK,
    );

    if (delivered !== null) {
      logger.info("billing.purchase.delivered", { purchaseId, productId: delivered.productId });
      reportGaps(purchaseId, delivered);
    }
  } catch (error) {
    throwServerError(error, "Purchase delivery");
  }
};
