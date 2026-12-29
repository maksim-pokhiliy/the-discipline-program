import { type Prisma, type Subscription } from "@prisma/client";

import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import { TX_BUDGET_DEFAULT } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import { withMappedErrors } from "../../utils";

import { reportBillingProblem } from "./billing-report";
import { moveEnrollmentsToLaterCover } from "./enrollment-cover";
import { oweClosed } from "./owed-email-events";
import { lockAthletePurchases, START_LOCK_WAIT_MS } from "./purchase-claim";
import { lockSubscription, settleSubscription, toSubscriptionState } from "./subscription-now";

const MAX_ENDS = 300;

const CLAIMED_CHARGE = { kind: "RENEWAL", stage: "CLAIMED" } satisfies Prisma.PurchaseWhereInput;

type DueSubscription = Pick<Subscription, "id" | "userId" | "productId">;

const readDueSubscriptions = async (now: Date): Promise<DueSubscription[]> => {
  const charged = await prisma.purchase.findMany({
    where: CLAIMED_CHARGE,
    select: { userId: true, productId: true },
  });

  return prisma.subscription.findMany({
    where: {
      OR: [
        { status: "ACTIVE", autoRenew: false, currentPeriodEnd: { lte: now } },
        { status: "CANCELED", currentPeriodEnd: { lte: now } },
        { status: "PAST_DUE", graceEndsAt: { lte: now } },
      ],
      NOT: charged,
    },
    orderBy: [{ currentPeriodEnd: "asc" }, { id: "asc" }],
    take: MAX_ENDS,
    select: { id: true, userId: true, productId: true },
  });
};

export const hasClaimedCharge = async (
  tx: TxClient,
  { userId, productId }: Pick<DueSubscription, "userId" | "productId">,
): Promise<boolean> =>
  (await tx.purchase.findFirst({
    where: { ...CLAIMED_CHARGE, userId, productId },
    select: { id: true },
  })) !== null;

const endInTx = async (tx: TxClient, due: DueSubscription, now: Date): Promise<boolean> => {
  const { userId, productId } = due;

  await lockAthletePurchases(tx, userId, START_LOCK_WAIT_MS);

  const subscription = await lockSubscription(tx, userId, productId);

  if (subscription === null || (await hasClaimedCharge(tx, due))) {
    return false;
  }

  const state = toSubscriptionState(subscription);
  const ended = settleSubscription(state, now);

  if (ended.status === state.status) {
    return false;
  }

  await moveEnrollmentsToLaterCover(tx, subscription, now);
  await tx.subscription.update({
    where: { id: subscription.id },
    data: { ...ended, cardToken: null, nextChargeAt: null },
  });
  await oweClosed(tx, subscription, ended, now);

  return true;
};

const endSubscription = async (due: DueSubscription, now: Date): Promise<boolean> => {
  const { id: subscriptionId, productId } = due;

  try {
    const isEnded = await withMappedErrors(
      prisma.$transaction((tx) => endInTx(tx, due, now), TX_BUDGET_DEFAULT),
      "Subscription",
    );

    if (isEnded) {
      logger.info("billing.subscription.ended", { subscriptionId, productId });
    }

    return isEnded;
  } catch (error) {
    reportBillingProblem("billing.subscription.end_failed", { subscriptionId }, error);

    return false;
  }
};

export const endDueSubscriptions = async (now: Date): Promise<number> => {
  let ended = 0;

  for (const due of await withMappedErrors(readDueSubscriptions(now), "Subscription")) {
    if (await endSubscription(due, now)) {
      ended += 1;
    }
  }

  return ended;
};

export const stopDeletedAthletes = async (now: Date): Promise<number> => {
  const { count } = await withMappedErrors(
    prisma.subscription.updateMany({
      where: {
        user: { deletedAt: { lte: now } },
        OR: [{ autoRenew: true }, { cardToken: { not: null } }],
      },
      data: { autoRenew: false, cardToken: null },
    }),
    "Subscription",
  );

  return count;
};
