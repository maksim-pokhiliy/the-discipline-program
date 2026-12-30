import { type Prisma, type PurchaseStage } from "@prisma/client";

import {
  type AthleteSubscription,
  type AthleteSubscriptionsResponse,
  SubscriptionStatus,
} from "@repo/contracts/billing/subscription";
import { ConflictError, NotFoundError } from "@repo/errors";

import { prisma } from "../../db/client";
import { TX_BUDGET_DEFAULT } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import { mapToAthleteSubscription } from "../../mappers/billing";
import { findOrThrow, withMappedErrors } from "../../utils";

import { moveEnrollmentsToLaterCover } from "./enrollment-cover";
import { oweCanceled, oweClosed } from "./owed-email-events";
import { type OwnRetry, readOwnRetry } from "./own-charge-rules";
import {
  canPay,
  currentPriceOf,
  type EnrolledPlanRow,
  ownPriceOf,
  type OwnSubscriptionRow,
  readEnrolledPlans,
  readOwnSubscriptions,
} from "./own-subscriptions";
import { lockAthletePurchases, START_LOCK_WAIT_MS } from "./purchase-claim";
import { closedReasonOf } from "./subscription-closed-reason";
import { isSubscriptionOpen, settleSubscription, toSubscriptionState } from "./subscription-now";
import { applySubscriptionEvent } from "./subscription-state-machine";
import { type SubscriptionState } from "./subscription-state-machine.types";

const MAX_CANCEL_ATTEMPTS = 3;
const STAGES_THAT_MAY_BE_PAID: PurchaseStage[] = ["CLAIMED", "OPEN", "UNCONFIRMED"];

export type BillingSubscriptionDeps = {
  now?: (() => Date) | undefined;
};

export type BillingSubscriptionApi = {
  list(userId: string): Promise<AthleteSubscriptionsResponse>;
  cancel(userId: string, subscriptionId: string): Promise<AthleteSubscription>;
};

const canCancel = ({ status, autoRenew }: SubscriptionState): boolean =>
  status === SubscriptionStatus.PAST_DUE || (status === SubscriptionStatus.ACTIVE && autoRenew);

const canRetryCharge = ({ offer, isBehindCharge }: OwnRetry): boolean =>
  offer.kind === "offered" && !isBehindCharge;

type OwnRows = { ownSubscriptions: OwnSubscriptionRow[]; enrolledPlans: EnrolledPlanRow[] };

const answerFor = (
  subscription: OwnSubscriptionRow,
  { state, retry }: { state: SubscriptionState; retry: OwnRetry | null },
  { ownSubscriptions, enrolledPlans }: OwnRows,
  now: Date,
): AthleteSubscription => {
  const settled = settleSubscription(state, now);
  const graceTerms = retry?.grace.terms ?? null;
  const currentPrice = graceTerms === null ? currentPriceOf(subscription) : ownPriceOf(graceTerms);
  const isAccessOpen = isSubscriptionOpen(settled, now);

  return mapToAthleteSubscription(subscription, {
    state: settled,
    currentPrice,
    isAccessOpen,
    canCancel: canCancel(settled),
    canPay: canPay(
      { subscription, state: settled, currentPrice, graceTerms },
      ownSubscriptions,
      now,
    ),
    canRetryCharge: retry !== null && canRetryCharge(retry),
    retriesLeft: retry?.retriesLeft ?? 0,
    closedReason: isAccessOpen ? null : closedReasonOf(settled),
    enrolledPlanIds: enrolledPlans
      .filter(({ subscriptionId }) => subscriptionId === subscription.id)
      .map(({ planId }) => planId),
  });
};

const listOwn = async (userId: string, now: Date): Promise<AthleteSubscription[]> => {
  const ownSubscriptions = await readOwnSubscriptions(prisma, userId);
  const enrolledPlans = await readEnrolledPlans(prisma, userId);

  return Promise.all(
    ownSubscriptions.map(async (subscription) => {
      const state = toSubscriptionState(subscription);
      const retry = await withMappedErrors(readOwnRetry(prisma, subscription, now), "Subscription");

      return answerFor(subscription, { state, retry }, { ownSubscriptions, enrolledPlans }, now);
    }),
  );
};

const cancelState = (state: SubscriptionState, now: Date): SubscriptionState => {
  const settled = settleSubscription(state, now);

  if (settled.status === SubscriptionStatus.ACTIVE && !settled.autoRenew) {
    throw new ConflictError("This subscription does not renew, there is nothing to cancel");
  }

  const transition = applySubscriptionEvent(settled, {
    kind: "cancel-requested",
    canceledAt: now,
  });

  return transition.kind === "applied" ? transition.next : settled;
};

const isRenewingPaymentComing = async (userId: string, productId: string): Promise<boolean> => {
  const lastPaid = await withMappedErrors(
    prisma.purchase.findFirst({
      where: { userId, productId, kind: "RENEWAL", stage: "PAID" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
    "Purchase",
  );
  const mayBePaidLate = {
    kind: "RENEWAL",
    stage: "CLOSED",
    providerRef: { not: null },
    deliveredAt: null,
    ...(lastPaid === null ? {} : { createdAt: { gt: lastPaid.createdAt } }),
  } satisfies Prisma.PurchaseWhereInput;
  const coming = await withMappedErrors(
    prisma.purchase.findFirst({
      where: {
        userId,
        productId,
        autoRenew: true,
        OR: [{ stage: { in: STAGES_THAT_MAY_BE_PAID } }, mayBePaidLate],
      },
      select: { id: true },
    }),
    "Purchase",
  );

  return coming !== null;
};

const stateAfterCancel = async (
  userId: string,
  { productId }: OwnSubscriptionRow,
  state: SubscriptionState,
  now: Date,
): Promise<SubscriptionState> => {
  const next = cancelState(state, now);
  const isAlreadyOver = state.canceledAt !== null || next.status === SubscriptionStatus.EXPIRED;

  return isAlreadyOver && (await isRenewingPaymentComing(userId, productId))
    ? { ...next, canceledAt: now }
    : next;
};

const isSameCancel = (state: SubscriptionState, next: SubscriptionState): boolean =>
  state.status === next.status && state.canceledAt?.getTime() === next.canceledAt?.getTime();

const isPlanShared = (
  { id, product }: OwnSubscriptionRow,
  ownSubscriptions: OwnSubscriptionRow[],
): boolean => {
  const planIds = new Set(product.plans.map(({ planId }) => planId));

  return ownSubscriptions.some(
    (other) => other.id !== id && other.product.plans.some(({ planId }) => planIds.has(planId)),
  );
};

type CancelWrite = { userId: string; id: string; read: SubscriptionState; next: SubscriptionState };

const updateCanceled = async (
  tx: TxClient,
  { userId, id, read, next }: CancelWrite,
): Promise<boolean> => {
  const { count } = await tx.subscription.updateMany({
    where: { id, userId, ...read },
    data: { ...next, cardToken: null },
  });

  return count === 1;
};

const oweEmailOfCancel = async (
  tx: TxClient,
  { id, read, next }: CancelWrite,
  now: Date,
): Promise<void> => {
  const written = await findOrThrow(tx.subscription.findUnique({ where: { id } }), "Subscription");
  const before = { ...written, ...read };

  await oweClosed(tx, before, next, now);
  await oweCanceled(tx, before, next, now);
};

const cancelInTx = async (
  tx: TxClient,
  write: CancelWrite,
  isShared: boolean,
  now: Date,
): Promise<EnrolledPlanRow[] | null> => {
  if (isShared) {
    await lockAthletePurchases(tx, write.userId, START_LOCK_WAIT_MS);
  }

  const isWritten = await updateCanceled(tx, write);

  if (!isWritten) {
    return null;
  }

  if (isShared) {
    await moveEnrollmentsToLaterCover(tx, write, now);
  }

  await oweEmailOfCancel(tx, write, now);

  return readEnrolledPlans(tx, write.userId);
};

const readPlansIfUnchanged = async ({
  userId,
  id,
  read,
}: CancelWrite): Promise<EnrolledPlanRow[] | null> => {
  const count = await prisma.subscription.count({ where: { id, userId, ...read } });

  return count === 1 ? readEnrolledPlans(prisma, userId) : null;
};

const writeCancel = (
  write: CancelWrite,
  isShared: boolean,
  now: Date,
): Promise<EnrolledPlanRow[] | null> =>
  isSameCancel(write.read, write.next)
    ? readPlansIfUnchanged(write)
    : prisma.$transaction((tx) => cancelInTx(tx, write, isShared, now), TX_BUDGET_DEFAULT);

const cancelSubscription = async (
  userId: string,
  subscriptionId: string,
  now: Date,
): Promise<AthleteSubscription> => {
  for (let attempt = 0; attempt < MAX_CANCEL_ATTEMPTS; attempt++) {
    const ownSubscriptions = await readOwnSubscriptions(prisma, userId);
    const subscription = ownSubscriptions.find(({ id }) => id === subscriptionId);

    if (subscription === undefined) {
      throw new NotFoundError("Subscription not found", { id: subscriptionId });
    }

    const state = toSubscriptionState(subscription);
    const next = await stateAfterCancel(userId, subscription, state, now);
    const write = { userId, id: subscriptionId, read: state, next };

    const writing = writeCancel(write, isPlanShared(subscription, ownSubscriptions), now);
    const enrolledPlans = await withMappedErrors(writing, "Subscription");

    if (enrolledPlans !== null) {
      return answerFor(
        subscription,
        { state: next, retry: null },
        { ownSubscriptions, enrolledPlans },
        now,
      );
    }
  }

  throw new ConflictError("This subscription is being changed, please try again", {
    id: subscriptionId,
  });
};

export const createBillingSubscriptionApi = ({
  now = () => new Date(),
}: BillingSubscriptionDeps = {}): BillingSubscriptionApi => ({
  list: async (userId) => ({ subscriptions: await listOwn(userId, now()) }),

  cancel: async (userId, subscriptionId) => cancelSubscription(userId, subscriptionId, now()),
});
