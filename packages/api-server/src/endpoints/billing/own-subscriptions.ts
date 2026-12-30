import { type Prisma } from "@prisma/client";

import { type TxClient } from "../../db/tx";
import { withMappedErrors } from "../../utils";

import { type GraceTerms } from "./grace-terms";
import { priceForSaleSelect, productForSaleSelect, saleDecisionOf } from "./purchase-rules";
import {
  settleSubscription,
  subscriptionStateSelect,
  toSubscriptionState,
} from "./subscription-now";
import { type SubscriptionState } from "./subscription-state-machine.types";

const ownSubscriptionSelect = {
  ...subscriptionStateSelect,
  id: true,
  userId: true,
  productId: true,
  provider: true,
  cardToken: true,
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

export type OwnSubscriptionRow = Prisma.SubscriptionGetPayload<{
  select: typeof ownSubscriptionSelect;
}>;

type CurrentPriceRow = Prisma.PriceGetPayload<{ select: typeof priceForSaleSelect }>;

export const readOwnSubscriptions = (
  client: Pick<TxClient, "subscription">,
  userId: string,
): Promise<OwnSubscriptionRow[]> =>
  withMappedErrors(
    client.subscription.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: ownSubscriptionSelect,
    }),
    "Subscription",
  );

const enrolledPlanSelect = {
  planId: true,
  subscriptionId: true,
} satisfies Prisma.PlanEnrollmentSelect;

export type EnrolledPlanRow = Prisma.PlanEnrollmentGetPayload<{
  select: typeof enrolledPlanSelect;
}>;

export const readEnrolledPlans = (
  client: Pick<TxClient, "planEnrollment">,
  userId: string,
): Promise<EnrolledPlanRow[]> =>
  withMappedErrors(
    client.planEnrollment.findMany({
      where: { athleteId: userId, subscriptionId: { not: null }, deletedAt: null },
      orderBy: { planId: "asc" },
      select: enrolledPlanSelect,
    }),
    "Plan enrollment",
  );

export const currentPriceOf = ({ price, product }: OwnSubscriptionRow): CurrentPriceRow | null =>
  price?.isActive ? price : (product.prices[0] ?? price);

export const ownPriceOf = ({
  priceId: id,
  amountCents,
  currency,
  periodCount,
  periodUnit,
}: GraceTerms): CurrentPriceRow => ({
  id,
  amountCents,
  currency,
  periodCount,
  periodUnit,
  autoRenew: true,
  isActive: true,
});

type PayableSubscription = {
  subscription: OwnSubscriptionRow;
  state: SubscriptionState;
  currentPrice: CurrentPriceRow | null;
  graceTerms: GraceTerms | null;
};

export const canPay = (
  { subscription: { productId, product }, state, currentPrice, graceTerms }: PayableSubscription,
  ownSubscriptions: OwnSubscriptionRow[],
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
      graceTerms,
    },
    now,
  ).kind === "for-sale";

export const canBuyAgain = async (
  client: Pick<TxClient, "subscription">,
  userId: string,
  subscriptionId: string,
  now: Date,
): Promise<boolean> => {
  const ownSubscriptions = await readOwnSubscriptions(client, userId);
  const subscription = ownSubscriptions.find(({ id }) => id === subscriptionId);

  if (subscription === undefined) {
    return false;
  }

  const state = settleSubscription(toSubscriptionState(subscription), now);

  const currentPrice = currentPriceOf(subscription);

  return canPay({ subscription, state, currentPrice, graceTerms: null }, ownSubscriptions, now);
};
