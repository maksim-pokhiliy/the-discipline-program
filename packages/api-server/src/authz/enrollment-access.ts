import { type Prisma } from "@prisma/client";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";
import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";

import { SUBSCRIPTION_STATUS_MAP } from "../mappers/billing";

export const enrollmentAccessSelect = {
  subscription: {
    select: { status: true, autoRenew: true, currentPeriodEnd: true, graceEndsAt: true },
  },
} satisfies Prisma.PlanEnrollmentSelect;

export type EnrollmentAccessInput = Prisma.PlanEnrollmentGetPayload<{
  select: typeof enrollmentAccessSelect;
}>;

const openUntil = (end: Date | null, now: Date): EnrollmentAccess =>
  end !== null && now < end ? EnrollmentAccess.OPEN : EnrollmentAccess.CLOSED;

export const resolveEnrollmentAccess = (
  { subscription }: EnrollmentAccessInput,
  now: Date,
): EnrollmentAccess => {
  if (subscription === null) {
    return EnrollmentAccess.OPEN;
  }

  const status = SUBSCRIPTION_STATUS_MAP[subscription.status];

  switch (status) {
    case SubscriptionStatus.ACTIVE:
      return subscription.autoRenew
        ? EnrollmentAccess.OPEN
        : openUntil(subscription.currentPeriodEnd, now);
    case SubscriptionStatus.PAST_DUE:
      return openUntil(subscription.graceEndsAt, now);
    case SubscriptionStatus.CANCELED:
      return openUntil(subscription.currentPeriodEnd, now);
    case SubscriptionStatus.EXPIRED:
      return EnrollmentAccess.CLOSED;
    default:
      status satisfies never;

      return EnrollmentAccess.CLOSED;
  }
};

export const isSubscriptionBacked = (_enrollment: EnrollmentAccessInput): boolean => {
  throw new Error("isSubscriptionBacked is not implemented");
};
