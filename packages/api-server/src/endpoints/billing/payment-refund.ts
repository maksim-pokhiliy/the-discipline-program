import {
  type ProductPlan,
  type Purchase,
  type Subscription,
  type Transaction,
} from "@prisma/client";

import { InternalServerError } from "@repo/errors";

import { type TxClient } from "../../db/tx";
import type { PurchaseState } from "../../infrastructure/payment";
import { findOrThrow } from "../../utils";
import { linkEnrollment } from "../lms/plan-enrollment";

import { isEndingLater } from "./paid-period";
import { findPaymentOf } from "./purchase-claim";
import {
  isSubscriptionOpen,
  lockSubscription,
  settleSubscription,
  subscriptionStateSelect,
  toSubscriptionState,
} from "./subscription-now";
import { applySubscriptionEvent } from "./subscription-state-machine";
import { type PaidPeriod } from "./subscription-state-machine.types";

export type RefundReading = { kind: "NONE" } | { kind: "PARTIAL" | "FULL"; returnedCents: number };

type ReturnReading = Exclude<RefundReading, { kind: "NONE" }>;

export type RecordRefundInput = {
  purchaseId: string;
  state: PurchaseState;
  now: Date;
};

const toReturnReading = (returnedCents: number, amountCents: number): ReturnReading => ({
  kind: returnedCents < amountCents ? "PARTIAL" : "FULL",
  returnedCents,
});

export const readRefund = ({
  status,
  amountCents,
  returnedCents,
}: PurchaseState): RefundReading => {
  const toldCents = returnedCents ?? 0;

  if (status === "REFUNDED") {
    return toReturnReading(toldCents === 0 ? amountCents : toldCents, amountCents);
  }

  return status === "SUCCEEDED" && toldCents > 0
    ? toReturnReading(toldCents, amountCents)
    : { kind: "NONE" };
};

const refundKeyOf = (providerTxId: string) =>
  ({ provider: "MONOBANK", providerTxId, kind: "REFUND" }) as const;

export const findDueRefund = async (
  tx: TxClient,
  state: PurchaseState,
): Promise<ReturnReading | null> => {
  const refund = readRefund(state);

  if (refund.kind === "NONE") {
    return null;
  }

  const recorded = await tx.transaction.findUnique({
    where: { provider_providerTxId_kind: refundKeyOf(state.providerRef) },
    select: { amountCents: true },
  });

  return recorded !== null && recorded.amountCents >= refund.returnedCents ? null : refund;
};

const takenPeriodOf = (
  { periodStart, periodEnd }: Pick<Transaction, "periodStart" | "periodEnd">,
  now: Date,
): PaidPeriod | null => {
  if (periodStart === null || periodEnd === null) {
    return null;
  }

  const takenFrom = periodStart > now ? periodStart : now;

  return takenFrom < periodEnd ? { periodStart: takenFrom, periodEnd } : null;
};

const shortenSubscription = async (
  tx: TxClient,
  subscription: Subscription,
  takenMs: number,
  now: Date,
): Promise<void> => {
  const state = settleSubscription(toSubscriptionState(subscription), now);
  const transition = applySubscriptionEvent(state, {
    kind: "payment-refunded",
    refundedAt: now,
    periodEnd: new Date(state.currentPeriodEnd.getTime() - takenMs),
  });

  if (transition.kind === "refused") {
    throw new InternalServerError("Refund cannot be applied to the subscription", {
      subscriptionId: subscription.id,
      reason: transition.reason,
    });
  }

  await tx.subscription.update({
    where: { id: subscription.id },
    data: { ...transition.next, cardToken: null },
  });
};

const readLaterPayments = async (
  tx: TxClient,
  subscriptionId: string,
  from: Date,
): Promise<Transaction[]> => {
  const later = await tx.transaction.findMany({
    where: { subscriptionId, kind: { not: "REFUND" }, periodStart: { gte: from } },
  });
  const refunds = await tx.transaction.findMany({
    where: { subscriptionId, kind: "REFUND" },
    select: { providerTxId: true, amountCents: true },
  });

  return later.filter(
    ({ providerTxId, amountCents }) =>
      !refunds.some(
        (refund) => refund.providerTxId === providerTxId && refund.amountCents >= amountCents,
      ),
  );
};

const moveLaterPayments = async (
  tx: TxClient,
  subscriptionId: string,
  from: Date,
  takenMs: number,
): Promise<void> => {
  const later = await readLaterPayments(tx, subscriptionId, from);
  const toEarlier = (date: Date | null): Date | null =>
    date === null ? null : new Date(date.getTime() - takenMs);

  for (const { id, periodStart, periodEnd } of later) {
    await tx.transaction.update({
      where: { id },
      data: { periodStart: toEarlier(periodStart), periodEnd: toEarlier(periodEnd) },
    });
  }
};

type BoundPlan = Pick<ProductPlan, "planId" | "delivery">;

const hasPlan = (plans: BoundPlan[], { planId, delivery }: BoundPlan): boolean =>
  plans.some((plan) => plan.planId === planId && plan.delivery === delivery);

const readCovers = (tx: TxClient, userId: string) =>
  tx.subscription.findMany({
    where: { userId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      ...subscriptionStateSelect,
      id: true,
      product: { select: { plans: { select: { planId: true, delivery: true } } } },
    },
  });

type Cover = Awaited<ReturnType<typeof readCovers>>[number];

const moveEnrollmentsToLaterCover = async (
  tx: TxClient,
  { id: subscriptionId, userId }: Subscription,
  now: Date,
): Promise<void> => {
  const enrollments = await tx.planEnrollment.findMany({
    where: { athleteId: userId, subscriptionId, deletedAt: null },
    select: { id: true, planId: true, copiedFromPlanId: true },
  });
  const subscriptions = await readCovers(tx, userId);
  const refunded = subscriptions.find(({ id }) => id === subscriptionId);
  const open = subscriptions.filter((subscription) => isSubscriptionOpen(subscription, now));

  if (refunded === undefined) {
    return;
  }

  for (const { id, planId, copiedFromPlanId } of enrollments) {
    const bound: BoundPlan =
      copiedFromPlanId === null
        ? { planId, delivery: "JOIN" }
        : { planId: copiedFromPlanId, delivery: "COPY" };
    const latest: Cover = open
      .filter(({ product }) => hasPlan(product.plans, bound))
      .reduce(
        (best, cover) =>
          isEndingLater(toSubscriptionState(cover), toSubscriptionState(best)) ? cover : best,
        refunded,
      );

    if (latest !== refunded) {
      await linkEnrollment(tx, id, latest.id);
    }
  }
};

const takeBack = async (
  tx: TxClient,
  { userId, productId }: Pick<Purchase, "userId" | "productId">,
  payment: Transaction,
  now: Date,
): Promise<PaidPeriod | null> => {
  const subscription = await lockSubscription(tx, userId, productId);

  if (subscription === null) {
    return null;
  }

  if (payment.periodEnd === null) {
    await tx.subscription.update({
      where: { id: subscription.id },
      data: { autoRenew: false, cardToken: null },
    });
    await moveEnrollmentsToLaterCover(tx, subscription, now);

    return null;
  }

  const taken = takenPeriodOf(payment, now);
  const takenMs = taken === null ? 0 : taken.periodEnd.getTime() - taken.periodStart.getTime();

  await shortenSubscription(tx, subscription, takenMs, now);

  if (taken !== null) {
    await moveLaterPayments(tx, subscription.id, payment.periodEnd, takenMs);
  }

  await moveEnrollmentsToLaterCover(tx, subscription, now);

  return taken;
};

const writeRefund = async (
  tx: TxClient,
  { userId, subscriptionId, currency, providerTxId }: Transaction,
  amountCents: number,
  paidAt: Date,
  taken: PaidPeriod | null,
): Promise<void> => {
  const told = { amountCents, paidAt, ...taken };

  await tx.transaction.upsert({
    where: { provider_providerTxId_kind: refundKeyOf(providerTxId) },
    create: {
      ...refundKeyOf(providerTxId),
      ...told,
      userId,
      subscriptionId,
      currency,
      status: "SUCCEEDED",
      idempotencyKey: `monobank:${providerTxId}:refund`,
    },
    update: told,
  });
};

export const recordRefund = async (
  tx: TxClient,
  { purchaseId, state, now }: RecordRefundInput,
): Promise<void> => {
  const refund = await findDueRefund(tx, state);

  if (refund === null) {
    return;
  }

  const purchase = await findOrThrow(
    tx.purchase.findUnique({ where: { id: purchaseId } }),
    "Purchase",
  );
  const payment = await findOrThrow(findPaymentOf(tx, purchase), "Payment");
  const refundedAt = state.modifiedAt < now ? state.modifiedAt : now;
  const isFull = refund.kind === "FULL";
  const taken = isFull ? await takeBack(tx, purchase, payment, now) : null;

  await writeRefund(tx, payment, refund.returnedCents, refundedAt, taken);

  if (isFull && purchase.deliveredAt === null) {
    await tx.purchase.update({ where: { id: purchaseId }, data: { deliveredAt: now } });
  }
};
