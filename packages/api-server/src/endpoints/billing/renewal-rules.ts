import {
  type PlanEnrollment,
  type Prisma,
  type Product,
  type Purchase,
  type Subscription,
  type TrainingPlan,
} from "@prisma/client";

import { MS_PER_DAY } from "../../utils/date-helpers";

import { CHALLENGE } from "./charge-verdict";

const LATE_PAGE_LIFE_MS = 3 * MS_PER_DAY;

export const CHARGE_LIFE_MS = MS_PER_DAY;

export const CLAIMED_CHARGE = {
  kind: "RENEWAL",
  stage: "CLAIMED",
} satisfies Prisma.PurchaseWhereInput;

type ChargeableRow = Pick<
  Subscription,
  "provider" | "status" | "autoRenew" | "currentPeriodEnd" | "graceEndsAt" | "nextChargeAt"
>;

export type GivenProgram = {
  plan: Pick<TrainingPlan, "status" | "deletedAt">;
  enrollment: Pick<PlanEnrollment, "status" | "deletedAt"> | null;
};

export const isInGrace = (
  { provider, status, graceEndsAt }: Pick<ChargeableRow, "provider" | "status" | "graceEndsAt">,
  now: Date,
): boolean =>
  provider === "MONOBANK" && status === "PAST_DUE" && graceEndsAt !== null && now < graceEndsAt;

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

export const holdingChargeWhere = (now: Date): Prisma.PurchaseWhereInput => ({
  ...CLAIMED_CHARGE,
  NOT: { pageUrl: { not: null }, expiresAt: { lte: now } },
});

export const isConfirmationOver = (
  { kind, stage, pageUrl, expiresAt }: Pick<Purchase, "kind" | "stage" | "pageUrl" | "expiresAt">,
  now: Date,
): boolean => kind === "RENEWAL" && stage === "CLAIMED" && pageUrl !== null && expiresAt <= now;

export const latePageWhere = (now: Date): Prisma.PurchaseWhereInput => ({
  kind: "RENEWAL",
  stage: "CLOSED",
  failureCode: CHALLENGE,
  providerRef: { not: null },
  deliveredAt: null,
  createdAt: { gt: new Date(now.getTime() - LATE_PAGE_LIFE_MS) },
});

const isGone = ({ plan, enrollment }: GivenProgram): boolean =>
  plan.deletedAt !== null ||
  plan.status === "ARCHIVED" ||
  (enrollment !== null && (enrollment.deletedAt !== null || enrollment.status === "REMOVED"));

export const isClosedForGood = (
  { deletedAt }: Pick<Product, "deletedAt">,
  programs: GivenProgram[],
): boolean => deletedAt !== null || programs.length === 0 || programs.some(isGone);
