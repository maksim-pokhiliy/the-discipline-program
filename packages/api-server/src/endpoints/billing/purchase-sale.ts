import { type Prisma, type Purchase } from "@prisma/client";

import { type AlreadyPaidPlan } from "@repo/contracts/billing/purchase";
import { AlreadyCoveredError, AlreadySubscribedError, NotForSaleError } from "@repo/errors";

import { type TxClient } from "../../db/tx";
import { findOrThrow } from "../../utils";

import { type GraceTerms } from "./grace-terms";
import { priceForSaleSelect, productForSaleSelect, saleDecisionOf } from "./purchase-rules";
import { subscriptionStateSelect, toSubscriptionState } from "./subscription-now";

export const TERM_FIELDS = [
  "productId",
  "priceId",
  "kind",
  "autoRenew",
  "amountCents",
  "currency",
  "periodCount",
  "periodUnit",
] as const;

export type PurchaseTerms = Pick<Purchase, (typeof TERM_FIELDS)[number]>;

const priceToBuySelect = {
  ...priceForSaleSelect,
  productId: true,
  product: { select: productForSaleSelect },
} satisfies Prisma.PriceSelect;

export type PriceToBuy = Prisma.PriceGetPayload<{ select: typeof priceToBuySelect }>;

const buyerSubscriptionSelect = {
  ...subscriptionStateSelect,
  id: true,
  productId: true,
  provider: true,
  product: { select: { title: true, plans: { select: { planId: true } } } },
} satisfies Prisma.SubscriptionSelect;

type BuyerSubscription = Prisma.SubscriptionGetPayload<{ select: typeof buyerSubscriptionSelect }>;

type SaleInputs = {
  price: PriceToBuy;
  subscriptions: BuyerSubscription[];
  graceTerms?: GraceTerms | null;
};

type Sale = { terms: PurchaseTerms; alreadyPaid: AlreadyPaidPlan[] };

export const readPriceToBuy = (
  client: Pick<TxClient, "price">,
  priceId: string,
): Promise<PriceToBuy> =>
  findOrThrow(
    client.price.findUnique({ where: { id: priceId }, select: priceToBuySelect }),
    "Price",
  );

export const readBuyerSubscriptions = (
  client: Pick<TxClient, "subscription">,
  userId: string,
): Promise<BuyerSubscription[]> =>
  client.subscription.findMany({ where: { userId }, select: buyerSubscriptionSelect });

export const readSaleInputs = async (
  tx: TxClient,
  userId: string,
  priceId: string,
): Promise<SaleInputs> => ({
  price: await readPriceToBuy(tx, priceId),
  subscriptions: await readBuyerSubscriptions(tx, userId),
});

export const decideSale = (
  { price, subscriptions, graceTerms = null }: SaleInputs,
  autoRenew: boolean,
  now: Date,
): Sale => {
  const { productId } = price;
  const own = subscriptions.find((subscription) => subscription.productId === productId);
  const ownState = own === undefined ? null : toSubscriptionState(own);
  const decision = saleDecisionOf(
    { price, productId, autoRenew, ownState, subscriptions, graceTerms },
    now,
  );

  switch (decision.kind) {
    case "already-subscribed":
      throw new AlreadySubscribedError(undefined, { subscriptionId: own?.id });
    case "not-for-sale":
      throw new NotForSaleError(undefined, { reason: decision.reason });
    case "already-covered":
      throw new AlreadyCoveredError(undefined, { coveredBy: decision.coveredBy });
    case "for-sale": {
      const { purchaseKind: kind, alreadyPaid } = decision;
      const { priceId, amountCents, currency, periodCount, periodUnit } = graceTerms ?? {
        ...price,
        priceId: price.id,
      };
      const terms = { amountCents, currency, periodCount, periodUnit };

      return { terms: { productId, priceId, kind, autoRenew, ...terms }, alreadyPaid };
    }
  }
};
