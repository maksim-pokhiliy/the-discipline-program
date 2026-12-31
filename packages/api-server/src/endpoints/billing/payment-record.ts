import { type Purchase, type Subscription } from "@prisma/client";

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
import { rememberBuyerLanguage } from "./buyer-language";
import { moveEnrollmentsToRenewed } from "./enrollment-cover";
import { type BecomePurchase, becomePurchaseInTx, reportBecamePurchase } from "./order-conversion";
import { owePaid } from "./owed-email-events";
import { type AppliedPayment, applyPayment, type Payment } from "./paid-period";
import { findDueRefund, readRefund, recordRefund, type RefundReading } from "./payment-refund";
import { fillMissingCard, paidTermsOf } from "./payment-terms";
import {
  findPaymentOf,
  lockAthletePurchases,
  PAYMENT_LOCK_WAIT_MS,
  paymentKindOf,
} from "./purchase-claim";
import { isBuyerDeleted, lockSubscription, toSubscriptionState } from "./subscription-now";
import { readToldPaymentInstant } from "./webhook-ledger";

export type RecordPaymentInput = {
  purchaseId: string;
  state: PurchaseState;
  now: Date;
};

export type PaymentRecordOutcome = {
  hasPeriod: boolean;
  isNew: boolean;
  isRenewal: boolean;
  productId: string;
};

type BoughtPeriod = { subscription: Subscription; isCardMissing: boolean } & Pick<
  AppliedPayment,
  "periodStart" | "periodEnd"
>;

type FirstSight = { hasPeriod: boolean; isCardMissing: boolean; isPeriodOver: boolean };

type RecordedPayment = PaymentRecordOutcome & {
  became: BecomePurchase | null;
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

const toPayment = (
  { kind, autoRenew, periodCount, periodUnit }: Purchase,
  paidAt: Date,
): Payment => {
  const bought = { paidAt, period: periodSchema.parse({ periodCount, periodUnit }) };

  return kind === "RENEWAL"
    ? { kind: "renewal", ...bought }
    : { kind: "purchase", autoRenew, ...bought };
};

const buyPeriod = async (
  tx: TxClient,
  purchase: Purchase,
  state: PurchaseState,
  paidAt: Date,
): Promise<BoughtPeriod> => {
  const { userId, productId, autoRenew } = purchase;
  const before = await lockSubscription(tx, userId, productId);
  const { next, periodStart, periodEnd } = applyPayment(
    before === null ? null : toSubscriptionState(before),
    toPayment(purchase, paidAt),
  );
  const paid = { ...next, ...paidTermsOf(purchase, state, before, next), nextChargeAt: null };
  const row = (await isBuyerDeleted(tx, userId))
    ? { ...paid, autoRenew: false, cardToken: null }
    : paid;
  const subscription =
    before === null
      ? await tx.subscription.create({ data: { userId, productId, ...row } })
      : await tx.subscription.update({ where: { id: before.id }, data: row });
  const isCanceled = row.status === SubscriptionStatus.CANCELED;

  return {
    subscription,
    periodStart,
    periodEnd,
    isCardMissing: autoRenew && row.autoRenew && !isCanceled && row.cardToken === null,
  };
};

const writePayment = async (
  tx: TxClient,
  purchase: Purchase,
  providerRef: string,
  paidAt: Date,
  bought: BoughtPeriod | null,
): Promise<void> => {
  const { userId, amountCents, currency } = purchase;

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
      subscriptionId: bought?.subscription.id ?? null,
      periodStart: bought?.periodStart ?? null,
      periodEnd: bought?.periodEnd ?? null,
    },
  });
};

const recordFirstSight = async (
  tx: TxClient,
  purchase: Purchase,
  input: RecordPaymentInput,
): Promise<FirstSight> => {
  const { state, now } = input;
  const { providerRef } = state;
  const { id, kind } = purchase;
  const paidAt = await paymentInstantOf(tx, input);
  const isReturned = readRefund(state).kind === "FULL";
  const bought = isReturned ? null : await buyPeriod(tx, purchase, state, paidAt);

  if (bought !== null && kind === "RENEWAL") {
    await moveEnrollmentsToRenewed(tx, bought.subscription.id, now);
  }

  await writePayment(tx, purchase, providerRef, paidAt, bought);
  await tx.purchase.update({
    where: { id },
    data: {
      providerRef,
      stage: isReturned ? "CLOSED" : "PAID",
      ...(isReturned || kind === "RENEWAL" ? { deliveredAt: now } : {}),
    },
  });

  const isPeriodOver = bought !== null && bought.periodEnd <= now;

  if (bought !== null && kind !== "RENEWAL") {
    await rememberBuyerLanguage(tx, purchase);
  }

  if (bought !== null) {
    await owePaid(tx, bought.subscription, purchase, isPeriodOver, now);
  }

  return {
    hasPeriod: bought !== null,
    isCardMissing: bought?.isCardMissing ?? false,
    isPeriodOver,
  };
};

const readRecord = (tx: TxClient, id: string): Promise<Purchase> =>
  findOrThrow(tx.purchase.findUnique({ where: { id } }), "Purchase");

const readBuyer = async (
  tx: TxClient,
  input: RecordPaymentInput,
): Promise<{ userId: string; became: BecomePurchase | null }> => {
  const { purchaseId, state, now } = input;
  const known = await tx.purchase.findUnique({ where: { id: purchaseId } });

  if (known !== null) {
    return { userId: known.userId, became: null };
  }

  const became = await becomePurchaseInTx(tx, {
    orderId: purchaseId,
    providerRef: state.providerRef,
    now,
    readPaidAt: () => paymentInstantOf(tx, input),
  });
  const { userId } = became ?? (await readRecord(tx, purchaseId));

  return { userId, became };
};

const recordInTx = async (tx: TxClient, input: RecordPaymentInput): Promise<RecordedPayment> => {
  const { purchaseId, state } = input;
  const { userId, became } = await readBuyer(tx, input);

  await lockAthletePurchases(tx, userId, PAYMENT_LOCK_WAIT_MS);

  const { providerRef } = state;
  const purchase = await readRecord(tx, purchaseId);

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
    isRenewal: purchase.kind === "RENEWAL",
    productId,
    refund: refund?.kind ?? "NONE",
    became,
  };
};

const logRecorded = (
  purchaseId: string,
  { isNew, isRenewal, hasPeriod, isCardMissing, isPeriodOver, productId, refund }: RecordedPayment,
): void => {
  if (isNew && hasPeriod) {
    logger.info(isRenewal ? "billing.renewal.paid" : "billing.payment.applied", {
      purchaseId,
      productId,
    });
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
    const { hasPeriod, isNew, isRenewal, productId, became } = recorded;

    if (became !== null) {
      reportBecamePurchase(became);
    }

    logRecorded(input.purchaseId, recorded);

    return { hasPeriod, isNew, isRenewal, productId };
  } catch (error) {
    return throwServerError(error, "Payment");
  }
};
