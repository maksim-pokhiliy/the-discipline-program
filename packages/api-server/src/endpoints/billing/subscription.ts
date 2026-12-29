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
import { withMappedErrors } from "../../utils";

import { moveEnrollmentsToLaterCover } from "./enrollment-cover";
import { lockAthletePurchases, START_LOCK_WAIT_MS } from "./purchase-claim";
import { priceForSaleSelect, productForSaleSelect, saleDecisionOf } from "./purchase-rules";
import {
  isSubscriptionOpen,
  settleSubscription,
  subscriptionStateSelect,
  toSubscriptionState,
} from "./subscription-now";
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

const listedSubscriptionSelect = {
  ...subscriptionStateSelect,
  id: true,
  productId: true,
  provider: true,
  price: { select: priceForSaleSelect },
  product: {
    select: {
      ...productForSaleSelect,
      prices: {
        where: { isActive: true },
        orderBy: { id: "asc" },
        take: 1,
        select: priceForSaleSelect,
      },
    },
  },
} satisfies Prisma.SubscriptionSelect;

type ListedSubscriptionRow = Prisma.SubscriptionGetPayload<{
  select: typeof listedSubscriptionSelect;
}>;

type CurrentPriceRow = Prisma.PriceGetPayload<{ select: typeof priceForSaleSelect }>;

const readOwnSubscriptions = (userId: string): Promise<ListedSubscriptionRow[]> =>
  withMappedErrors(
    prisma.subscription.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: listedSubscriptionSelect,
    }),
    "Subscription",
  );

const currentPriceOf = ({ price, product }: ListedSubscriptionRow): CurrentPriceRow | null =>
  price?.isActive ? price : (product.prices[0] ?? price);

const canCancel = ({ status, autoRenew }: SubscriptionState): boolean =>
  status === SubscriptionStatus.PAST_DUE || (status === SubscriptionStatus.ACTIVE && autoRenew);

const canPay = (
  { productId, product }: ListedSubscriptionRow,
  state: SubscriptionState,
  currentPrice: CurrentPriceRow | null,
  ownSubscriptions: ListedSubscriptionRow[],
  now: Date,
): boolean =>
  currentPrice !== null &&
  saleDecisionOf(
    {
      price: { ...currentPrice, product },
      productId,
      autoRenew: false,
      ownState: state,
      subscriptions: ownSubscriptions,
    },
    now,
  ).kind === "for-sale";

const answerFor = (
  subscription: ListedSubscriptionRow,
  state: SubscriptionState,
  ownSubscriptions: ListedSubscriptionRow[],
  now: Date,
): AthleteSubscription => {
  const settled = settleSubscription(state, now);
  const currentPrice = currentPriceOf(subscription);

  return mapToAthleteSubscription(subscription, {
    state: settled,
    currentPrice,
    isAccessOpen: isSubscriptionOpen(settled, now),
    canCancel: canCancel(settled),
    canPay: canPay(subscription, settled, currentPrice, ownSubscriptions, now),
    canRetryCharge: false,
    retriesLeft: 0,
  });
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
  { productId }: ListedSubscriptionRow,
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
  { id, product }: ListedSubscriptionRow,
  ownSubscriptions: ListedSubscriptionRow[],
): boolean => {
  const planIds = new Set(product.plans.map(({ planId }) => planId));

  return ownSubscriptions.some(
    (other) => other.id !== id && other.product.plans.some(({ planId }) => planIds.has(planId)),
  );
};

type CancelWrite = { userId: string; id: string; read: SubscriptionState; next: SubscriptionState };

const updateCanceled = async (
  client: Pick<TxClient, "subscription">,
  { userId, id, read, next }: CancelWrite,
): Promise<boolean> => {
  const { count } = await client.subscription.updateMany({
    where: { id, userId, ...read },
    data: { ...next, cardToken: null },
  });

  return count === 1;
};

const cancelAndMoveEnrollments = (write: CancelWrite, now: Date): Promise<boolean> =>
  prisma.$transaction(async (tx) => {
    await lockAthletePurchases(tx, write.userId, START_LOCK_WAIT_MS);

    const isWritten = await updateCanceled(tx, write);

    if (isWritten) {
      await moveEnrollmentsToLaterCover(tx, write, now);
    }

    return isWritten;
  }, TX_BUDGET_DEFAULT);

const isStillAsRead = async ({ userId, id, read }: CancelWrite): Promise<boolean> =>
  (await prisma.subscription.count({ where: { id, userId, ...read } })) === 1;

const writeCancel = (write: CancelWrite, isShared: boolean, now: Date): Promise<boolean> => {
  if (isSameCancel(write.read, write.next)) {
    return isStillAsRead(write);
  }

  return isShared ? cancelAndMoveEnrollments(write, now) : updateCanceled(prisma, write);
};

const cancelSubscription = async (
  userId: string,
  subscriptionId: string,
  now: Date,
): Promise<AthleteSubscription> => {
  for (let attempt = 0; attempt < MAX_CANCEL_ATTEMPTS; attempt++) {
    const ownSubscriptions = await readOwnSubscriptions(userId);
    const subscription = ownSubscriptions.find(({ id }) => id === subscriptionId);

    if (subscription === undefined) {
      throw new NotFoundError("Subscription not found", { id: subscriptionId });
    }

    const state = toSubscriptionState(subscription);
    const next = await stateAfterCancel(userId, subscription, state, now);
    const write = { userId, id: subscriptionId, read: state, next };

    const writing = writeCancel(write, isPlanShared(subscription, ownSubscriptions), now);

    if (await withMappedErrors(writing, "Subscription")) {
      return answerFor(subscription, next, ownSubscriptions, now);
    }
  }

  throw new ConflictError("This subscription is being changed, please try again", {
    id: subscriptionId,
  });
};

export const createBillingSubscriptionApi = ({
  now = () => new Date(),
}: BillingSubscriptionDeps = {}): BillingSubscriptionApi => ({
  list: async (userId) => {
    const requestedAt = now();
    const ownSubscriptions = await readOwnSubscriptions(userId);

    return {
      subscriptions: ownSubscriptions.map((subscription) =>
        answerFor(subscription, toSubscriptionState(subscription), ownSubscriptions, requestedAt),
      ),
    };
  },

  cancel: async (userId, subscriptionId) => cancelSubscription(userId, subscriptionId, now()),
});
