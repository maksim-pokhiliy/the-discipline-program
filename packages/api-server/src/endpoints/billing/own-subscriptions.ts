import { type Prisma } from "@prisma/client";

import { type TxClient } from "../../db/tx";
import { withMappedErrors } from "../../utils";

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

export const currentPriceOf = ({ price, product }: OwnSubscriptionRow): CurrentPriceRow | null =>
  price?.isActive ? price : (product.prices[0] ?? price);

export const canPay = (
  { productId, product }: OwnSubscriptionRow,
  state: SubscriptionState,
  currentPrice: CurrentPriceRow | null,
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

  return canPay(subscription, state, currentPriceOf(subscription), ownSubscriptions, now);
};
