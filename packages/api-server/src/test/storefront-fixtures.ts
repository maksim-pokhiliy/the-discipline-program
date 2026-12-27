import {
  BillingProvider,
  Currency,
  PeriodUnit,
  type PlanDelivery,
  type Prisma,
  type Price,
  type Product,
  type Purchase,
  PurchaseKind,
  PurchaseStage,
  type Subscription,
  SubscriptionStatus,
  type TrainingPlan,
} from "@prisma/client";

import {
  type BillingFixtureIds,
  createTestPrice,
  createTestProductPlan,
  createTestSubscription,
  createTrackedPlanCreator,
} from "./billing-helpers";
import { cleanupRaw, createTestPlan, createTestProduct } from "./helpers";

const MS_PER_HOUR = 3_600_000;

type PlanOverrides = Partial<Omit<Prisma.TrainingPlanUncheckedCreateInput, "creatorId">>;
type ProductOverrides = Partial<Prisma.ProductUncheckedCreateInput>;
type PriceOverrides = Partial<Omit<Prisma.PriceUncheckedCreateInput, "productId">>;
type SubscriptionOverrides = Partial<
  Omit<Prisma.SubscriptionUncheckedCreateInput, "userId" | "productId">
>;

export type ProductOnSale = {
  product: Product;
  price: Price;
  plans: TrainingPlan[];
};

type ProductOnSaleOptions = {
  plans?: TrainingPlan[];
  delivery?: PlanDelivery;
  product?: ProductOverrides;
  price?: PriceOverrides;
};

export const createPlanOnSale = async (
  ids: BillingFixtureIds,
  overrides: PlanOverrides = {},
): Promise<TrainingPlan> => {
  const creator = await createTrackedPlanCreator(ids);
  const plan = await createTestPlan(creator.id, { status: "ACTIVE", ...overrides });

  ids.planIds.push(plan.id);

  return plan;
};

export const createProductOnSale = async (
  ids: BillingFixtureIds,
  options: ProductOnSaleOptions = {},
): Promise<ProductOnSale> => {
  const plans = options.plans ?? [await createPlanOnSale(ids)];
  const product = await createTestProduct({ isActive: true, ...options.product });

  ids.productIds.push(product.id);

  for (const plan of plans) {
    await createTestProductPlan(
      product.id,
      plan.id,
      options.delivery === undefined ? {} : { delivery: options.delivery },
    );
  }

  const price = await createTestPrice(product.id, {
    currency: Currency.UAH,
    periodCount: 4,
    periodUnit: PeriodUnit.WEEK,
    autoRenew: true,
    isActive: true,
    ...options.price,
  });

  return { product, price, plans };
};

export const createPaidSubscription = (
  userId: string,
  { product, price }: Pick<ProductOnSale, "product" | "price">,
  overrides: SubscriptionOverrides,
): Promise<Subscription> =>
  createTestSubscription(userId, product.id, {
    provider: BillingProvider.MONOBANK,
    priceId: price.id,
    status: SubscriptionStatus.ACTIVE,
    ...overrides,
  });

export const createTestPurchase = (
  userId: string,
  { product, price }: Pick<ProductOnSale, "product" | "price">,
  startedAt: Date,
  overrides: Partial<Prisma.PurchaseUncheckedCreateInput> = {},
): Promise<Purchase> =>
  cleanupRaw.purchase.create({
    data: {
      userId,
      productId: product.id,
      priceId: price.id,
      kind: PurchaseKind.NEW,
      autoRenew: false,
      amountCents: price.amountCents,
      currency: price.currency,
      periodCount: price.periodCount,
      periodUnit: price.periodUnit,
      stage: PurchaseStage.CLAIMED,
      expiresAt: new Date(startedAt.getTime() + MS_PER_HOUR),
      createdAt: startedAt,
      updatedAt: startedAt,
      ...overrides,
    },
  });

export const readPurchase = (id: string): Promise<Purchase> =>
  cleanupRaw.purchase.findUniqueOrThrow({ where: { id } });

export const listPurchases = (userId: string): Promise<Purchase[]> =>
  cleanupRaw.purchase.findMany({
    where: { userId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

export const readSubscription = (id: string): Promise<Subscription> =>
  cleanupRaw.subscription.findUniqueOrThrow({ where: { id } });
