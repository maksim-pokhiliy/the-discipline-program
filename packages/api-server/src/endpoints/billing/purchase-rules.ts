import { type Prisma, type PurchaseKind } from "@prisma/client";

import { type AlreadyPaidPlan } from "@repo/contracts/billing/purchase";

import { notImplemented } from "../../utils/not-implemented";

import { type SubscriptionState } from "./subscription-state-machine.types";

export type SaleRefusal =
  | "PRODUCT_INACTIVE"
  | "NO_PLAN"
  | "PLAN_NOT_DELIVERABLE"
  | "PRICE_INACTIVE"
  | "AMOUNT_NOT_POSITIVE"
  | "CURRENCY_NOT_SUPPORTED"
  | "AUTO_RENEW_NOT_OFFERED";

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

export const purchaseKindOf = (_state: SubscriptionState | null, _now: Date): PurchaseKind | null =>
  notImplemented("purchaseKindOf");

export const saleRefusalOf = (_price: PriceForSale, _autoRenew: boolean): SaleRefusal | null =>
  notImplemented("saleRefusalOf");

export const findAlreadyPaidPlans = (
  _plans: ProductPlanToPay[],
  _subscriptions: CoverCandidate[],
  _productId: string,
  _now: Date,
): AlreadyPaidPlan[] => notImplemented("findAlreadyPaidPlans");
