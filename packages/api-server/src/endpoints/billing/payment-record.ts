import { type Prisma, type Purchase, type Subscription } from "@prisma/client";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";
import { periodSchema } from "@repo/contracts/common";
import { InternalServerError } from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import { TX_BUDGET_LONG } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import type { PurchaseState } from "../../infrastructure/payment";
import { findOrThrow } from "../../utils";

import { reportBillingProblem, throwServerError } from "./billing-report";
import { encryptCardToken } from "./card-token-cipher";
import { type AppliedPayment, applyPayment } from "./paid-period";
import { findDueRefund, readRefund, recordRefund, type RefundReading } from "./payment-refund";
import {
  findPaymentOf,
  lockAthletePurchases,
  PAYMENT_LOCK_WAIT_MS,
  paymentKindOf,
} from "./purchase-claim";
import { lockSubscription, toSubscriptionState } from "./subscription-now";
import { type SubscriptionState } from "./subscription-state-machine.types";
import { readToldPaymentInstant } from "./webhook-ledger";

export type RecordPaymentInput = {
  purchaseId: string;
  state: PurchaseState;
  now: Date;
};

export type PaymentRecordOutcome = {
  hasPeriod: boolean;
  isNew: boolean;
  productId: string;
};

type BoughtPeriod = { subscriptionId: string; isCardMissing: boolean } & Pick<
  AppliedPayment,
  "periodStart" | "periodEnd"
>;

type FirstSight = { hasPeriod: boolean; isCardMissing: boolean; isPeriodOver: boolean };

type RecordedPayment = PaymentRecordOutcome & {
  isCardMissing: boolean;
  isPeriodOver: boolean;
  refund: RefundReading["kind"];
};

const paymentInstantOf = async (
  tx: TxClient,
  { purchaseId, state, now }: RecordPaymentInput,
): Promise<Date> => {
  const told = await readToldPaymentInstant(tx, purchaseId, state.providerRef);
  const isRefundFree = state.status === "SUCCEEDED" && readRefund(state).kind === "NONE";
  const known = [told, isRefundFree ? state.modifiedAt : null].filter((date) => date !== null);
  const instants = known.length === 0 ? [state.createdAt] : known;

  return new Date(Math.min(now.getTime(), ...instants.map((date) => date.getTime())));
};

const encryptStoredCard = ({ storedCard }: PurchaseState, { userId, autoRenew }: Purchase) =>
  autoRenew && storedCard?.status === "STORED"
    ? encryptCardToken(storedCard.cardToken, userId)
    : null;

const paidTermsOf = (
  purchase: Purchase,
  before: Subscription | null,
  next: SubscriptionState,
  storedCardToken: string | null,
): Pick<Prisma.SubscriptionUncheckedCreateInput, "provider" | "priceId" | "cardToken"> => {
  const isRenewing = before !== null && before.status === "ACTIVE" && before.autoRenew;

  if (isRenewing && !purchase.autoRenew && before.provider === "MONOBANK") {
    return { provider: before.provider, priceId: before.priceId, cardToken: before.cardToken };
  }

  const keptCardToken = isRenewing ? before.cardToken : null;
  const isCanceled = next.status === SubscriptionStatus.CANCELED;

  return {
    provider: "MONOBANK",
    priceId: purchase.priceId,
    cardToken: isCanceled ? null : (storedCardToken ?? keptCardToken),
  };
};

const isBuyerDeleted = async (tx: TxClient, id: string): Promise<boolean> =>
  (await tx.user.findUnique({ where: { id }, select: { id: true } })) === null;

const buyPeriod = async (
  tx: TxClient,
  purchase: Purchase,
  state: PurchaseState,
  paidAt: Date,
): Promise<BoughtPeriod> => {
  const { userId, productId, autoRenew, periodCount, periodUnit } = purchase;
  const before = await lockSubscription(tx, userId, productId);
  const { next, periodStart, periodEnd } = applyPayment(
    before === null ? null : toSubscriptionState(before),
    {
      kind: "purchase",
      paidAt,
      period: periodSchema.parse({ periodCount, periodUnit }),
      autoRenew,
    },
  );
  const terms = paidTermsOf(purchase, before, next, encryptStoredCard(state, purchase));
  const paid = { ...next, ...terms };
  const row = (await isBuyerDeleted(tx, userId))
    ? { ...paid, autoRenew: false, cardToken: null }
    : paid;
  const { id: subscriptionId } =
    before === null
      ? await tx.subscription.create({ data: { userId, productId, ...row } })
      : await tx.subscription.update({ where: { id: before.id }, data: row });
  const isCanceled = row.status === SubscriptionStatus.CANCELED;

  return {
    subscriptionId,
    periodStart,
    periodEnd,
    isCardMissing: autoRenew && row.autoRenew && !isCanceled && row.cardToken === null,
  };
};

const recordFirstSight = async (
  tx: TxClient,
  purchase: Purchase,
  input: RecordPaymentInput,
): Promise<FirstSight> => {
  const { state, now } = input;
  const { providerRef } = state;
  const { id, userId, amountCents, currency } = purchase;
  const paidAt = await paymentInstantOf(tx, input);
  const isReturned = readRefund(state).kind === "FULL";
  const bought = isReturned ? null : await buyPeriod(tx, purchase, state, paidAt);

  await tx.transaction.create({
    data: {
      userId,
      amountCents,
      currency,
      paidAt,
      provider: "MONOBANK",
      kind: paymentKindOf(purchase),
      status: "SUCCEEDED",
      providerTxId: providerRef,
      idempotencyKey: `monobank:${providerRef}:payment`,
      subscriptionId: bought?.subscriptionId ?? null,
      periodStart: bought?.periodStart ?? null,
      periodEnd: bought?.periodEnd ?? null,
    },
  });
  await tx.purchase.update({
    where: { id },
    data: {
      providerRef,
      ...(isReturned ? { stage: "CLOSED", deliveredAt: now } : { stage: "PAID" }),
    },
  });

  return {
    hasPeriod: bought !== null,
    isCardMissing: bought?.isCardMissing ?? false,
    isPeriodOver: bought !== null && bought.periodEnd <= now,
  };
};

const fillMissingCard = async (
  tx: TxClient,
  purchase: Purchase,
  state: PurchaseState,
): Promise<void> => {
  const cardToken = encryptStoredCard(state, purchase);

  if (cardToken === null || readRefund(state).kind === "FULL") {
    return;
  }

  const { userId, productId } = purchase;

  if (await isBuyerDeleted(tx, userId)) {
    return;
  }

  const latestPayment = await tx.transaction.findFirst({
    where: { subscription: { userId, productId }, kind: { not: "REFUND" } },
    orderBy: [{ paidAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    select: { providerTxId: true },
  });

  if (latestPayment?.providerTxId !== state.providerRef) {
    return;
  }

  await tx.subscription.updateMany({
    where: { userId, productId, status: "ACTIVE", autoRenew: true, cardToken: null },
    data: { cardToken },
  });
};

const recordInTx = async (tx: TxClient, input: RecordPaymentInput): Promise<RecordedPayment> => {
  const { purchaseId, state } = input;
  const readPurchase = () =>
    findOrThrow(tx.purchase.findUnique({ where: { id: purchaseId } }), "Purchase");
  const { userId } = await readPurchase();

  await lockAthletePurchases(tx, userId, PAYMENT_LOCK_WAIT_MS);

  const { providerRef } = state;
  const purchase = await readPurchase();

  if (purchase.providerRef !== null && purchase.providerRef !== providerRef) {
    throw new InternalServerError("The purchase holds another invoice", { purchaseId });
  }

  const payment = await findPaymentOf(tx, { ...purchase, providerRef });
  const { productId } = purchase;
  const isNew = payment === null;
  const written = isNew
    ? await recordFirstSight(tx, purchase, input)
    : { hasPeriod: payment.periodStart !== null, isCardMissing: false, isPeriodOver: false };

  if (!isNew) {
    await fillMissingCard(tx, purchase, state);
  }

  const refund = await findDueRefund(tx, state);

  if (refund !== null) {
    await recordRefund(tx, input);
  }

  return {
    ...written,
    hasPeriod: written.hasPeriod && readRefund(state).kind !== "FULL",
    isNew,
    productId,
    refund: refund?.kind ?? "NONE",
  };
};

const logRecorded = (
  purchaseId: string,
  { isNew, hasPeriod, isCardMissing, isPeriodOver, productId, refund }: RecordedPayment,
): void => {
  if (isNew && hasPeriod) {
    logger.info("billing.payment.applied", { purchaseId, productId });
  }

  if (isPeriodOver) {
    reportBillingProblem(
      "billing.payment.period_over",
      { purchaseId, productId },
      new InternalServerError("A payment was applied after its whole period was over"),
    );
  }

  if (isCardMissing) {
    logger.warn("billing.payment.card_missing", { purchaseId, productId });
  }

  if (refund !== "NONE") {
    logger.info("billing.payment.refunded", { purchaseId, productId, refund });
  }
};

export const recordPayment = async (input: RecordPaymentInput): Promise<PaymentRecordOutcome> => {
  try {
    const recorded = await prisma.$transaction((tx) => recordInTx(tx, input), TX_BUDGET_LONG);
    const { hasPeriod, isNew, productId } = recorded;

    logRecorded(input.purchaseId, recorded);

    return { hasPeriod, isNew, productId };
  } catch (error) {
    return throwServerError(error, "Payment");
  }
};
