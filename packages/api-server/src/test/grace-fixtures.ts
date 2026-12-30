import { type PlanDelivery, type Prisma, type Subscription } from "@prisma/client";

import { type SaleRefusal } from "../endpoints/billing/purchase-rules";

import { type BillingFixtureIds } from "./billing-helpers";
import { cleanupRaw } from "./helpers";
import { MS_PER_DAY, MS_PER_MINUTE, PURCHASE_NOW } from "./purchase-stand";
import {
  after,
  createRenewalRecord,
  createSubscriber,
  type RenewingOptions,
  type Subscriber,
} from "./renewal-fixtures";

export const OWN_TERMS = {
  amountCents: 90_000,
  currency: "UAH",
  periodCount: 4,
  periodUnit: "WEEK",
} as const;

const DELETED = { deletedAt: after(PURCHASE_NOW, -MS_PER_DAY) };
const ARCHIVED = { status: "ARCHIVED" } as const;

type InGraceOptions = Omit<RenewingOptions, "form"> & { delivery?: PlanDelivery };

export const createInGrace = (
  ids: BillingFixtureIds,
  { delivery = "JOIN", purchase = {}, ...options }: InGraceOptions = {},
): Promise<Subscriber> =>
  createSubscriber(ids, {
    ...options,
    form: "in-grace",
    onSale: { delivery },
    purchase: { ...OWN_TERMS, ...purchase },
  });

export const endOfGraceOf = ({ graceEndsAt }: Subscription): Date => {
  if (graceEndsAt === null) {
    throw new Error("the subscription is not in a grace");
  }

  return graceEndsAt;
};

export type Change = (subscriber: Subscriber) => Promise<unknown>;

export const changePrice =
  (data: Prisma.PriceUpdateInput): Change =>
  ({ stand }) =>
    cleanupRaw.price.update({ where: { id: stand.onSale.price.id }, data });

export const changeProduct =
  (data: Prisma.ProductUpdateInput): Change =>
  ({ stand }) =>
    cleanupRaw.product.update({ where: { id: stand.onSale.product.id }, data });

export const changeRow =
  (data: Prisma.SubscriptionUpdateInput): Change =>
  ({ subscription }) =>
    cleanupRaw.subscription.update({ where: { id: subscription.id }, data });

const changePlanOnSale =
  (data: Prisma.TrainingPlanUpdateInput): Change =>
  ({ stand }) =>
    cleanupRaw.trainingPlan.update({ where: { id: stand.onSale.plans[0]?.id ?? "" }, data });

const changeHisPlan =
  (data: Prisma.TrainingPlanUpdateInput): Change =>
  ({ enrollments }) =>
    cleanupRaw.trainingPlan.update({ where: { id: enrollments[0]?.planId ?? "" }, data });

const removeFromProgram: Change = ({ enrollments }) =>
  cleanupRaw.planEnrollment.update({
    where: { id: enrollments[0]?.id ?? "" },
    data: { status: "REMOVED" },
  });

type SaleChange = { name: string; delivery: PlanDelivery; change: Change };

export const HARMLESS_CHANGES: SaleChange[] = [
  { name: "a raised price", delivery: "JOIN", change: changePrice({ amountCents: 155_500 }) },
  { name: "a lowered price", delivery: "JOIN", change: changePrice({ amountCents: 50_000 }) },
  { name: "a price of 0", delivery: "JOIN", change: changePrice({ amountCents: 0 }) },
  {
    name: "a price for another period",
    delivery: "JOIN",
    change: changePrice({ periodCount: 1, periodUnit: "MONTH" }),
  },
  {
    name: "a price in another currency",
    delivery: "JOIN",
    change: changePrice({ currency: "USD" }),
  },
  { name: "an inactive price", delivery: "JOIN", change: changePrice({ isActive: false }) },
  {
    name: "a price without the auto-renewing form",
    delivery: "JOIN",
    change: changePrice({ autoRenew: false }),
  },
  { name: "a product off sale", delivery: "JOIN", change: changeProduct({ isActive: false }) },
  { name: "a plan in draft", delivery: "JOIN", change: changePlanOnSale({ status: "DRAFT" }) },
  {
    name: "an archived template of his copy",
    delivery: "COPY",
    change: changePlanOnSale(ARCHIVED),
  },
];

export const CLOSED_PROGRAMS: (SaleChange & { reason: SaleRefusal })[] = [
  {
    name: "the product is deleted",
    delivery: "JOIN",
    change: changeProduct(DELETED),
    reason: "PRODUCT_INACTIVE",
  },
  {
    name: "the product has no plan",
    delivery: "JOIN",
    change: changeProduct({ plans: { deleteMany: {} } }),
    reason: "NO_PLAN",
  },
  {
    name: "the program is archived",
    delivery: "JOIN",
    change: changePlanOnSale(ARCHIVED),
    reason: "PLAN_NOT_DELIVERABLE",
  },
  {
    name: "the program is deleted",
    delivery: "JOIN",
    change: changePlanOnSale(DELETED),
    reason: "PLAN_NOT_DELIVERABLE",
  },
  {
    name: "his own copy is archived",
    delivery: "COPY",
    change: changeHisPlan(ARCHIVED),
    reason: "PLAN_NOT_DELIVERABLE",
  },
  {
    name: "the coach removed him from the program",
    delivery: "JOIN",
    change: removeFromProgram,
    reason: "PLAN_NOT_DELIVERABLE",
  },
];

type AttemptOptions = Parameters<typeof createRenewalRecord>[1];

export const addOwnAttempt = (
  { stand }: Pick<Subscriber, "stand">,
  { purchase = {}, ...options }: AttemptOptions = {},
) =>
  createRenewalRecord(stand, {
    ageMs: MS_PER_MINUTE,
    ...options,
    purchase: { ...OWN_TERMS, startedBy: "ATHLETE", ...purchase },
  });

export const addDeclinedAttempts = async (
  subscriber: Pick<Subscriber, "stand">,
  count: number,
): Promise<void> => {
  for (let attempt = 0; attempt < count; attempt++) {
    await addOwnAttempt(subscriber, { stage: "CLOSED", failureCode: "59" });
  }
};
