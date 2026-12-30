import { type Prisma, type PurchaseKind } from "@prisma/client";

import { type AlreadyPaidPlan } from "@repo/contracts/billing/purchase";
import { SubscriptionStatus } from "@repo/contracts/billing/subscription";

import { isSubscriptionOpen, settleSubscription } from "./subscription-now";
import { type SubscriptionState } from "./subscription-state-machine.types";

export type SaleRefusal =
  | "PRODUCT_INACTIVE"
  | "NO_PLAN"
  | "PLAN_NOT_DELIVERABLE"
  | "PRICE_INACTIVE"
  | "CURRENCY_NOT_SUPPORTED"
  | "AUTO_RENEW_NOT_OFFERED"
  | "FREE_ALREADY_USED";

export type PriceForSale = Prisma.PriceGetPayload<{
  select: {
    amountCents: true;
    currency: true;
    autoRenew: true;
    isActive: true;
    product: {
      select: {
        isActive: true;
        deletedAt: true;
        plans: {
          select: { delivery: true; plan: { select: { status: true; deletedAt: true } } };
        };
      };
    };
  };
}>;

export type ProductPlanToPay = Prisma.ProductPlanGetPayload<{
  select: { planId: true; plan: { select: { name: true } } };
}>;

export type CoverCandidate = Prisma.SubscriptionGetPayload<{
  select: {
    id: true;
    productId: true;
    provider: true;
    status: true;
    autoRenew: true;
    currentPeriodEnd: true;
    graceEndsAt: true;
    product: { select: { title: true; plans: { select: { planId: true } } } };
  };
}>;

export const productForSaleSelect = {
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
} satisfies Prisma.ProductSelect;

export const priceForSaleSelect = {
  id: true,
  amountCents: true,
  currency: true,
  periodCount: true,
  periodUnit: true,
  autoRenew: true,
  isActive: true,
} satisfies Prisma.PriceSelect;

type SaleRequest = {
  price: PriceForSale & { product: { plans: ProductPlanToPay[] } };
  productId: string;
  autoRenew: boolean;
  ownState: SubscriptionState | null;
  subscriptions: CoverCandidate[];
  graceTerms?: (Pick<PriceForSale, "currency"> & { refusal: SaleRefusal | null }) | null;
};

export type SaleDecision =
  | { kind: "already-subscribed" }
  | { kind: "not-for-sale"; reason: SaleRefusal }
  | { kind: "already-covered"; coveredBy: AlreadyPaidPlan[] }
  | { kind: "for-sale"; purchaseKind: PurchaseKind; alreadyPaid: AlreadyPaidPlan[] };

type BoundPlan = PriceForSale["product"]["plans"][number];

export const purchaseKindOf = (state: SubscriptionState | null, now: Date): PurchaseKind | null => {
  if (state === null) {
    return "NEW";
  }

  const settled = settleSubscription(state, now);

  switch (settled.status) {
    case SubscriptionStatus.ACTIVE:
      return settled.autoRenew ? null : "EXTENSION";
    case SubscriptionStatus.CANCELED:
      return "EXTENSION";
    case SubscriptionStatus.PAST_DUE:
      return "PAY_NOW";
    case SubscriptionStatus.EXPIRED:
      return "NEW";
  }
};

const isDeliverable = ({ delivery, plan }: BoundPlan): boolean => {
  if (plan.deletedAt !== null) {
    return false;
  }

  switch (delivery) {
    case "JOIN":
      return plan.status === "ACTIVE";
    case "COPY":
      return plan.status !== "ARCHIVED";
  }
};

export const isFreePrice = ({ amountCents }: Pick<PriceForSale, "amountCents">): boolean =>
  amountCents === 0;

const isCurrencySupported = ({ currency }: Pick<PriceForSale, "currency">): boolean =>
  currency === "UAH";

export const saleRefusalOf = (price: PriceForSale, autoRenew: boolean): SaleRefusal | null => {
  const { product } = price;

  if (!product.isActive || product.deletedAt !== null) {
    return "PRODUCT_INACTIVE";
  }

  if (product.plans.length === 0) {
    return "NO_PLAN";
  }

  if (!product.plans.every(isDeliverable)) {
    return "PLAN_NOT_DELIVERABLE";
  }

  if (!price.isActive) {
    return "PRICE_INACTIVE";
  }

  if (!isCurrencySupported(price)) {
    return "CURRENCY_NOT_SUPPORTED";
  }

  const isAutoRenewOffered = price.autoRenew && !isFreePrice(price);

  return autoRenew && !isAutoRenewOffered ? "AUTO_RENEW_NOT_OFFERED" : null;
};

const graceRefusalOf = (graceTerms: NonNullable<SaleRequest["graceTerms"]>): SaleRefusal | null =>
  graceTerms.refusal ?? (isCurrencySupported(graceTerms) ? null : "CURRENCY_NOT_SUPPORTED");

export const findAlreadyPaidPlans = (
  plans: ProductPlanToPay[],
  subscriptions: CoverCandidate[],
  productId: string,
  now: Date,
): AlreadyPaidPlan[] => {
  const covers = subscriptions.filter(
    (subscription) =>
      subscription.provider === "MONOBANK" &&
      subscription.productId !== productId &&
      isSubscriptionOpen(subscription, now),
  );

  return plans.flatMap(({ planId, plan }) =>
    covers
      .filter(({ product }) => product.plans.some((covered) => covered.planId === planId))
      .map((cover) => ({
        planId,
        planName: plan.name,
        subscriptionId: cover.id,
        productId: cover.productId,
        productTitle: cover.product.title,
      })),
  );
};

const isEveryPlanPaid = (
  plans: Pick<ProductPlanToPay, "planId">[],
  alreadyPaid: AlreadyPaidPlan[],
): boolean => plans.every(({ planId }) => alreadyPaid.some((paid) => paid.planId === planId));

export const saleDecisionOf = (
  { price, productId, autoRenew, ownState, subscriptions, graceTerms = null }: SaleRequest,
  now: Date,
): SaleDecision => {
  const purchaseKind = purchaseKindOf(ownState, now);

  if (purchaseKind === null) {
    return { kind: "already-subscribed" };
  }

  if (graceTerms === null && ownState !== null && isFreePrice(price)) {
    return { kind: "not-for-sale", reason: "FREE_ALREADY_USED" };
  }

  const reason = graceTerms === null ? saleRefusalOf(price, autoRenew) : graceRefusalOf(graceTerms);

  if (reason !== null) {
    return { kind: "not-for-sale", reason };
  }

  const { plans } = price.product;
  const alreadyPaid = findAlreadyPaidPlans(plans, subscriptions, productId, now);

  return isEveryPlanPaid(plans, alreadyPaid)
    ? { kind: "already-covered", coveredBy: alreadyPaid }
    : { kind: "for-sale", purchaseKind, alreadyPaid };
};
