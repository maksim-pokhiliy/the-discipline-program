import {
  type PlanEnrollment,
  type Prisma,
  type Product,
  type Subscription,
  type TrainingPlan,
} from "@prisma/client";

type ChargeableRow = Pick<
  Subscription,
  "provider" | "status" | "autoRenew" | "currentPeriodEnd" | "graceEndsAt" | "nextChargeAt"
>;

export type GivenProgram = {
  plan: Pick<TrainingPlan, "status" | "deletedAt">;
  enrollment: Pick<PlanEnrollment, "status" | "deletedAt"> | null;
};

export const isChargeDue = (
  { provider, status, autoRenew, currentPeriodEnd, graceEndsAt, nextChargeAt }: ChargeableRow,
  now: Date,
): boolean => {
  if (provider !== "MONOBANK" || !autoRenew || (nextChargeAt !== null && nextChargeAt > now)) {
    return false;
  }

  switch (status) {
    case "ACTIVE":
      return currentPeriodEnd <= now;
    case "PAST_DUE":
      return graceEndsAt !== null && now < graceEndsAt;
    case "CANCELED":
    case "EXPIRED":
      return false;
  }
};

export const chargeDueWhere = (now: Date): Prisma.SubscriptionWhereInput => ({
  provider: "MONOBANK",
  autoRenew: true,
  AND: [
    {
      OR: [
        { status: "ACTIVE", currentPeriodEnd: { lte: now } },
        { status: "PAST_DUE", graceEndsAt: { gt: now } },
      ],
    },
    { OR: [{ nextChargeAt: null }, { nextChargeAt: { lte: now } }] },
  ],
});

const isGone = ({ plan, enrollment }: GivenProgram): boolean =>
  plan.deletedAt !== null ||
  plan.status === "ARCHIVED" ||
  (enrollment !== null && (enrollment.deletedAt !== null || enrollment.status === "REMOVED"));

export const isClosedForGood = (
  { deletedAt }: Pick<Product, "deletedAt">,
  programs: GivenProgram[],
): boolean => deletedAt !== null || programs.length === 0 || programs.some(isGone);
