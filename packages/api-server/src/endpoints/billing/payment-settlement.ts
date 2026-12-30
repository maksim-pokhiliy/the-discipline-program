import { type Purchase } from "@prisma/client";

import { BadGatewayError, TimeoutError } from "@repo/errors";

import { prisma } from "../../db/client";
import type { PaymentPort, PurchaseState, PurchaseStatus } from "../../infrastructure/payment";
import { withMappedErrors } from "../../utils";

import { failureCodeOf } from "./billing-report";
import { CHALLENGE } from "./charge-verdict";
import { recordPayment } from "./payment-record";
import { readRefund } from "./payment-refund";
import { closeOpenPurchase } from "./purchase-claim";
import { deliverPurchase } from "./purchase-delivery";
import { isPastItsLife } from "./purchase-invoice";
import { findMismatch, refuseInvoice } from "./purchase-mismatch";
import { declineChallengedCharge } from "./renewal-decline";
import {
  closeExpiredCharge,
  closeLatePage,
  isChargeAwaited,
  settleFailedCharge,
} from "./renewal-outcome";
import { finishEventsOfPurchase, readUnfinishedMessages } from "./webhook-ledger";

export const NOT_CONFIRMED = "NOT_CONFIRMED";

const PROGRESS: Record<PurchaseStatus, number> = {
  AWAITING_PAYMENT: 0,
  PROCESSING: 1,
  HELD: 1,
  FAILED: 2,
  EXPIRED: 2,
  SUCCEEDED: 3,
  REFUNDED: 4,
};

export type SettlementDeps = {
  payment: PaymentPort;
  now: () => Date;
};

export type SettlementTarget = {
  purchaseId: string;
  providerRef: string;
  toldStatus: PurchaseStatus | null;
  toldReturnedCents: number;
  isPageLeftOnMismatch?: boolean;
};

export type StatusReading = { state: PurchaseState; readAt: Date };

export type SettlementOutcome =
  | "APPLIED"
  | "REFUNDED"
  | "CLOSED"
  | "NOTHING_DUE"
  | "UNKNOWN_PURCHASE"
  | "INVOICE_MISMATCH";

export const settlementFailureCodeOf = (error: unknown): string =>
  error instanceof BadGatewayError && error.details?.reason === NOT_CONFIRMED
    ? NOT_CONFIRMED
    : failureCodeOf(error);

const readRecord = (purchaseId: string): Promise<Purchase | null> =>
  withMappedErrors(prisma.purchase.findUnique({ where: { id: purchaseId } }), "Purchase");

const closeUnpaidCharge = async (
  { now }: Pick<SettlementDeps, "now">,
  charge: Purchase,
  { status, failureCode }: PurchaseState,
): Promise<SettlementOutcome> => {
  if (status !== "FAILED" && status !== "EXPIRED") {
    return "NOTHING_DUE";
  }

  const isEndedWithoutReason = status === "EXPIRED" || failureCode === null;

  if (charge.stage === "CLOSED" && charge.failureCode === CHALLENGE) {
    await closeLatePage(charge);
  } else if (charge.pageUrl !== null && isEndedWithoutReason) {
    await declineChallengedCharge(charge, now);
  } else if (status === "FAILED") {
    await settleFailedCharge(charge, failureCode, now);
  } else {
    await closeExpiredCharge(charge);
  }

  return "CLOSED";
};

const closeUnpaidPage = async (
  { now }: Pick<SettlementDeps, "now">,
  page: Purchase,
  { status, providerRef }: PurchaseState,
): Promise<SettlementOutcome> => {
  if (status === "EXPIRED" || (status === "FAILED" && isPastItsLife(page, now()))) {
    await closeOpenPurchase(page.id, providerRef);

    return "CLOSED";
  }

  return "NOTHING_DUE";
};

const applyState = async (
  deps: Pick<SettlementDeps, "now">,
  purchase: Purchase,
  state: PurchaseState,
): Promise<SettlementOutcome> => {
  const { now } = deps;
  const { id: purchaseId, kind } = purchase;
  const { status } = state;

  if (status !== "SUCCEEDED" && status !== "REFUNDED") {
    return kind === "RENEWAL"
      ? closeUnpaidCharge(deps, purchase, state)
      : closeUnpaidPage(deps, purchase, state);
  }

  const { hasPeriod, isNew } = await recordPayment({ purchaseId, state, now: now() });

  if (hasPeriod && kind !== "RENEWAL") {
    await deliverPurchase(purchaseId, now());
  }

  if (readRefund(state).kind === "FULL") {
    return "REFUNDED";
  }

  return isNew ? "APPLIED" : "NOTHING_DUE";
};

export const applyInvoiceState = async (
  deps: SettlementDeps,
  purchaseId: string,
  state: PurchaseState,
): Promise<SettlementOutcome> => {
  const purchase = await readRecord(purchaseId);

  if (purchase === null) {
    return "UNKNOWN_PURCHASE";
  }

  const mismatch = findMismatch(purchase, state);

  return mismatch === null
    ? applyState(deps, purchase, state)
    : refuseInvoice(purchase, state, mismatch);
};

const isShownBy = (
  state: PurchaseState,
  { toldStatus, toldReturnedCents }: Pick<SettlementTarget, "toldStatus" | "toldReturnedCents">,
): boolean => {
  const refund = readRefund(state);
  const returnedCents = refund.kind === "NONE" ? 0 : refund.returnedCents;
  const isStatusShown = toldStatus === null || PROGRESS[state.status] >= PROGRESS[toldStatus];

  return isStatusShown && returnedCents >= toldReturnedCents;
};

const finishIncludedEvents = async (
  { id: purchaseId, userId }: Purchase,
  { state, readAt }: StatusReading,
  now: Date,
): Promise<void> => {
  const unfinished = await readUnfinishedMessages(userId);
  const isEveryMessageShown = unfinished
    .filter((told) => told.purchaseId === purchaseId && told.providerRef === state.providerRef)
    .every((told) => isShownBy(state, told));

  if (isEveryMessageShown) {
    await finishEventsOfPurchase(purchaseId, readAt, now);
  }
};

export const isOutage = (error: unknown): boolean =>
  error instanceof TimeoutError ||
  (error instanceof BadGatewayError && error.details?.issues === undefined);

export const readStatus = async (
  { payment, now }: SettlementDeps,
  providerRef: string,
): Promise<StatusReading> => {
  const readAt = now();

  return { state: await payment.fetchPurchase(providerRef), readAt };
};

export const settleReading = async (
  deps: SettlementDeps,
  purchase: Purchase,
  target: SettlementTarget,
  reading: StatusReading,
): Promise<SettlementOutcome> => {
  const { purchaseId, providerRef } = target;
  const { state, readAt } = reading;
  const mismatch = findMismatch({ ...purchase, providerRef }, state);

  if (mismatch !== null) {
    const outcome = await refuseInvoice(purchase, target, mismatch);

    await finishEventsOfPurchase(purchaseId, readAt, deps.now(), "INVOICE_MISMATCH");

    return outcome;
  }

  if (!isShownBy(state, target)) {
    throw new BadGatewayError("monobank does not confirm the payment yet", {
      reason: NOT_CONFIRMED,
      purchaseId,
    });
  }

  const outcome = await applyState(deps, purchase, state);

  await finishIncludedEvents(purchase, reading, deps.now());

  return outcome;
};

export const settlePayment = async (
  deps: SettlementDeps,
  target: SettlementTarget,
): Promise<SettlementOutcome> => {
  const { purchaseId, providerRef } = target;
  const purchase = await readRecord(purchaseId);

  if (purchase === null) {
    return "UNKNOWN_PURCHASE";
  }

  if (purchase.providerRef !== null && purchase.providerRef !== providerRef) {
    return refuseInvoice(purchase, target, "invoice");
  }

  return settleReading(deps, purchase, target, await readStatus(deps, providerRef));
};

const isEndedByDecline = (purchase: Purchase, declinedRef: string, now: Date): boolean => {
  const { kind, stage, providerRef } = purchase;

  if (kind === "RENEWAL") {
    return isChargeAwaited(stage) && (providerRef === null || providerRef === declinedRef);
  }

  return stage === "OPEN" && providerRef === declinedRef && isPastItsLife(purchase, now);
};

export const settleDeclined = async (
  deps: SettlementDeps,
  purchaseId: string,
  providerRef: string,
): Promise<SettlementOutcome> => {
  const purchase = await readRecord(purchaseId);

  return purchase !== null && isEndedByDecline(purchase, providerRef, deps.now())
    ? settlePayment(deps, { purchaseId, providerRef, toldStatus: null, toldReturnedCents: 0 })
    : "NOTHING_DUE";
};
