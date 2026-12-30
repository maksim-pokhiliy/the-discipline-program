import { type Prisma } from "@prisma/client";

import { type AthleteSubscription, type CurrentPrice } from "@repo/contracts/billing/subscription";
import { periodSchema } from "@repo/contracts/common";

import { CURRENCY_MAP } from "../common";

export type AthleteSubscriptionRow = Prisma.SubscriptionGetPayload<{
  select: { id: true; productId: true; product: { select: { title: true } } };
}>;

export type AthleteSubscriptionPriceRow = Prisma.PriceGetPayload<{
  select: {
    id: true;
    amountCents: true;
    currency: true;
    periodCount: true;
    periodUnit: true;
    autoRenew: true;
  };
}>;

export type AthleteSubscriptionAnswers = Pick<
  AthleteSubscription,
  | "isAccessOpen"
  | "canCancel"
  | "canPay"
  | "canRetryCharge"
  | "retriesLeft"
  | "closedReason"
  | "enrolledPlanIds"
> & {
  state: Pick<
    AthleteSubscription,
    | "status"
    | "autoRenew"
    | "currentPeriodStart"
    | "currentPeriodEnd"
    | "graceEndsAt"
    | "canceledAt"
    | "endedAt"
  >;
  currentPrice: AthleteSubscriptionPriceRow | null;
};

const mapToCurrentPrice = (price: AthleteSubscriptionPriceRow): CurrentPrice => ({
  ...periodSchema.parse({ periodCount: price.periodCount, periodUnit: price.periodUnit }),
  id: price.id,
  amountCents: price.amountCents,
  currency: CURRENCY_MAP[price.currency],
  isAutoRenewOffered: price.autoRenew,
});

export const mapToAthleteSubscription = (
  subscription: AthleteSubscriptionRow,
  {
    state,
    currentPrice,
    isAccessOpen,
    canCancel,
    canPay,
    canRetryCharge,
    retriesLeft,
    closedReason,
    enrolledPlanIds,
  }: AthleteSubscriptionAnswers,
): AthleteSubscription => ({
  id: subscription.id,
  productId: subscription.productId,
  productTitle: subscription.product.title,
  status: state.status,
  autoRenew: state.autoRenew,
  currentPeriodStart: state.currentPeriodStart,
  currentPeriodEnd: state.currentPeriodEnd,
  graceEndsAt: state.graceEndsAt,
  canceledAt: state.canceledAt,
  endedAt: state.endedAt,
  currentPrice: currentPrice === null ? null : mapToCurrentPrice(currentPrice),
  isAccessOpen,
  canCancel,
  canPay,
  canRetryCharge,
  retriesLeft,
  closedReason,
  enrolledPlanIds,
});
