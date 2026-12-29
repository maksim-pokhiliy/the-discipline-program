import { type Prisma, type Subscription } from "@prisma/client";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";
import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";

import { type EnrollmentAccessInput, resolveEnrollmentAccess } from "../../authz/enrollment-access";
import { type TxClient } from "../../db/tx";
import { SUBSCRIPTION_STATUS_MAP } from "../../mappers/billing";

import { applySubscriptionEvent } from "./subscription-state-machine";
import { type SubscriptionState } from "./subscription-state-machine.types";

export const subscriptionStateSelect = {
  status: true,
  autoRenew: true,
  currentPeriodStart: true,
  currentPeriodEnd: true,
  graceEndsAt: true,
  canceledAt: true,
  endedAt: true,
} satisfies Prisma.SubscriptionSelect;

export type SubscriptionStateRow = Prisma.SubscriptionGetPayload<{
  select: typeof subscriptionStateSelect;
}>;

export const lockSubscription = async (
  tx: TxClient,
  userId: string,
  productId: string,
): Promise<Subscription | null> => {
  await tx.$executeRaw`SELECT 1 FROM app_subscriptions WHERE "userId" = ${userId} AND "productId" = ${productId} FOR UPDATE`;

  return tx.subscription.findUnique({ where: { userId_productId: { userId, productId } } });
};

export const isBuyerDeleted = async (tx: TxClient, id: string): Promise<boolean> =>
  (await tx.user.findUnique({ where: { id }, select: { id: true } })) === null;

export const toSubscriptionState = (row: SubscriptionStateRow): SubscriptionState => ({
  status: SUBSCRIPTION_STATUS_MAP[row.status],
  autoRenew: row.autoRenew,
  currentPeriodStart: row.currentPeriodStart,
  currentPeriodEnd: row.currentPeriodEnd,
  graceEndsAt: row.graceEndsAt,
  canceledAt: row.canceledAt,
  endedAt: row.endedAt,
});

export const isSubscriptionOpen = (
  subscription: NonNullable<EnrollmentAccessInput["subscription"]>,
  now: Date,
): boolean => resolveEnrollmentAccess({ subscription }, now) === EnrollmentAccess.OPEN;

export const settleSubscription = (state: SubscriptionState, now: Date): SubscriptionState => {
  const transition = applySubscriptionEvent(
    state,
    state.status === SubscriptionStatus.PAST_DUE
      ? { kind: "grace-ended", now }
      : { kind: "period-ended", now },
  );

  return transition.kind === "applied" ? transition.next : state;
};
