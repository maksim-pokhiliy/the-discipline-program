import { type Prisma, type Purchase, type Subscription } from "@prisma/client";

import { type TxClient } from "../../db/tx";
import { findOrThrow } from "../../utils";

import { type GivenProgram } from "./renewal-rules";

export type SoldTerms = Pick<
  Purchase,
  "priceId" | "amountCents" | "currency" | "periodCount" | "periodUnit"
>;

const NEWEST_FIRST = [
  { createdAt: "desc" },
  { id: "desc" },
] satisfies Prisma.PurchaseOrderByWithRelationInput[] &
  Prisma.PlanEnrollmentOrderByWithRelationInput[];

const newestEnrollmentOf = (athleteId: string) =>
  ({
    where: { athleteId },
    orderBy: NEWEST_FIRST,
    take: 1,
    select: { status: true, deletedAt: true },
  }) satisfies Prisma.TrainingPlan$enrollmentsArgs;

const renewedProductSelect = (athleteId: string) =>
  ({
    title: true,
    deletedAt: true,
    plans: {
      select: {
        planId: true,
        delivery: true,
        plan: {
          select: {
            status: true,
            deletedAt: true,
            enrollments: newestEnrollmentOf(athleteId),
            copiedEnrollments: {
              where: { athleteId },
              orderBy: [{ plan: { createdAt: "desc" } }, ...NEWEST_FIRST],
              take: 1,
              select: {
                plan: {
                  select: {
                    status: true,
                    deletedAt: true,
                    enrollments: newestEnrollmentOf(athleteId),
                  },
                },
              },
            },
          },
        },
      },
    },
  }) satisfies Prisma.ProductSelect;

export type RenewedPurchase = { purchaseId: string; providerRef: string };

type RenewedProduct = Prisma.ProductGetPayload<{ select: ReturnType<typeof renewedProductSelect> }>;

export type RenewedSubscription = {
  isAthleteDeleted: boolean;
  product: Pick<RenewedProduct, "title" | "deletedAt">;
  plans: Pick<RenewedProduct["plans"][number], "planId">[];
  programs: GivenProgram[];
};

const programGivenBy = ({ delivery, plan }: RenewedProduct["plans"][number]): GivenProgram => {
  if (delivery === "JOIN") {
    return { plan, enrollment: plan.enrollments[0] ?? null };
  }

  const copy = plan.copiedEnrollments[0]?.plan;

  return copy === undefined
    ? { plan, enrollment: null }
    : { plan: copy, enrollment: copy.enrollments[0] ?? null };
};

export const readRenewed = async (
  client: Pick<TxClient, "subscription">,
  { id, userId }: Pick<Subscription, "id" | "userId">,
): Promise<RenewedSubscription> => {
  const { user, product } = await findOrThrow(
    client.subscription.findUnique({
      where: { id },
      select: {
        user: { select: { deletedAt: true } },
        product: { select: renewedProductSelect(userId) },
      },
    }),
    "Subscription",
  );
  const { plans } = product;

  return {
    isAthleteDeleted: user.deletedAt !== null,
    product,
    plans,
    programs: plans.map(programGivenBy),
  };
};

export const doubtfulChargeWhere = ({
  userId,
  productId,
  currentPeriodEnd,
}: Pick<Subscription, "userId" | "productId" | "currentPeriodEnd">): Prisma.PurchaseWhereInput => ({
  userId,
  productId,
  kind: "RENEWAL",
  stage: "UNCONFIRMED",
  createdAt: { gte: currentPeriodEnd },
});

export const findDoubtfulCharges = (
  tx: TxClient,
  subscription: Subscription,
): Promise<Pick<Purchase, "id" | "startedBy">[]> =>
  tx.purchase.findMany({
    where: doubtfulChargeWhere(subscription),
    orderBy: NEWEST_FIRST,
    select: { id: true, startedBy: true },
  });

export const findSoldTerms = (
  client: Pick<TxClient, "purchase">,
  { userId, productId }: Pick<Subscription, "userId" | "productId">,
): Promise<SoldTerms | null> =>
  client.purchase.findFirst({
    where: { userId, productId, stage: "PAID", autoRenew: true },
    orderBy: NEWEST_FIRST,
    select: {
      priceId: true,
      amountCents: true,
      currency: true,
      periodCount: true,
      periodUnit: true,
    },
  });

export const findPurchaseWithCard = async (
  tx: TxClient,
  { userId, productId }: Subscription,
): Promise<RenewedPurchase | null> => {
  const purchase = await tx.purchase.findFirst({
    where: {
      userId,
      productId,
      stage: "PAID",
      autoRenew: true,
      kind: { not: "RENEWAL" },
      providerRef: { not: null },
    },
    orderBy: NEWEST_FIRST,
    select: { id: true, providerRef: true },
  });

  return purchase === null || purchase.providerRef === null
    ? null
    : { purchaseId: purchase.id, providerRef: purchase.providerRef };
};
