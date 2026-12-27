import { type Prisma } from "@prisma/client";

import {
  type AthleteSubscription,
  type AthleteSubscriptionsResponse,
  SubscriptionStatus,
} from "@repo/contracts/billing/subscription";
import { ConflictError, NotFoundError } from "@repo/errors";

import { prisma } from "../../db/client";
import { mapToAthleteSubscription } from "../../mappers/billing";
import { handlePrismaError } from "../../utils/prisma-error-handler";

import {
  findAlreadyPaidPlans,
  isEveryPlanPaid,
  purchaseKindOf,
  saleRefusalOf,
} from "./purchase-rules";
import {
  isSubscriptionOpen,
  settleSubscription,
  subscriptionStateSelect,
  toSubscriptionState,
} from "./subscription-now";
import { applySubscriptionEvent } from "./subscription-state-machine";
import { type SubscriptionState } from "./subscription-state-machine.types";

const MAX_CANCEL_ATTEMPTS = 3;

export type BillingSubscriptionDeps = {
  now?: (() => Date) | undefined;
};

export type BillingSubscriptionApi = {
  list(userId: string): Promise<AthleteSubscriptionsResponse>;
  cancel(userId: string, subscriptionId: string): Promise<AthleteSubscription>;
};

const currentPriceSelect = {
  id: true,
  amountCents: true,
  currency: true,
  periodCount: true,
  periodUnit: true,
  autoRenew: true,
  isActive: true,
} satisfies Prisma.PriceSelect;

const ownSubscriptionSelect = {
  ...subscriptionStateSelect,
  id: true,
  productId: true,
  provider: true,
  price: { select: currentPriceSelect },
  product: {
    select: {
      title: true,
      isActive: true,
      deletedAt: true,
      plans: {
        select: {
          planId: true,
          delivery: true,
          plan: { select: { name: true, status: true, deletedAt: true } },
        },
      },
      prices: {
        where: { isActive: true },
        orderBy: { id: "asc" },
        take: 1,
        select: currentPriceSelect,
      },
    },
  },
} satisfies Prisma.SubscriptionSelect;

type OwnSubscriptionRow = Prisma.SubscriptionGetPayload<{ select: typeof ownSubscriptionSelect }>;

type CurrentPriceRow = Prisma.PriceGetPayload<{ select: typeof currentPriceSelect }>;

const readOwnSubscriptions = (userId: string): Promise<OwnSubscriptionRow[]> =>
  prisma.subscription.findMany({
    where: { userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: ownSubscriptionSelect,
  });

const currentPriceOf = ({ price, product }: OwnSubscriptionRow): CurrentPriceRow | null =>
  price?.isActive ? price : (product.prices[0] ?? price);

const canCancel = ({ status, autoRenew }: SubscriptionState): boolean =>
  status === SubscriptionStatus.PAST_DUE || (status === SubscriptionStatus.ACTIVE && autoRenew);

const canPay = (
  { productId, product }: OwnSubscriptionRow,
  state: SubscriptionState,
  currentPrice: CurrentPriceRow | null,
  ownSubscriptions: OwnSubscriptionRow[],
  now: Date,
): boolean =>
  currentPrice !== null &&
  purchaseKindOf(state, now) !== null &&
  saleRefusalOf({ ...currentPrice, product }, false) === null &&
  !isEveryPlanPaid(
    product.plans,
    findAlreadyPaidPlans(product.plans, ownSubscriptions, productId, now),
  );

const answerFor = (
  subscription: OwnSubscriptionRow,
  state: SubscriptionState,
  ownSubscriptions: OwnSubscriptionRow[],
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

const writeCancel = async (
  userId: string,
  id: string,
  read: SubscriptionState,
  next: SubscriptionState,
): Promise<boolean> => {
  try {
    const { count } = await prisma.subscription.updateMany({
      where: { id, userId, ...read },
      data: { ...next, cardToken: null },
    });

    return count === 1;
  } catch (error) {
    return handlePrismaError(error, { entity: "Subscription" });
  }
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
    const next = cancelState(state, now);
    const isUnchanged = next.status === state.status;

    if (isUnchanged || (await writeCancel(userId, subscriptionId, state, next))) {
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
