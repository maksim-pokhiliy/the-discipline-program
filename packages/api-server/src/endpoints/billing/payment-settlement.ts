import { type Purchase } from "@prisma/client";

import { BadGatewayError, InternalServerError, TimeoutError } from "@repo/errors";

import { prisma } from "../../db/client";
import type { PaymentPort, PurchaseState, PurchaseStatus } from "../../infrastructure/payment";
import { CURRENCY_MAP } from "../../mappers/common";
import { withMappedErrors } from "../../utils";

import { failureCodeOf, reportBillingProblem } from "./billing-report";
import { recordPayment } from "./payment-record";
import { readRefund } from "./payment-refund";
import { closeOpenPurchase } from "./purchase-claim";
import { deliverPurchase } from "./purchase-delivery";
import { isPastItsLife } from "./purchase-invoice";
import { finishEventsOfPurchase, readUnfinishedMessages } from "./webhook-ledger";

const NOT_CONFIRMED = "NOT_CONFIRMED";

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
};

export type StatusReading = { state: PurchaseState; readAt: Date };

export type SettlementOutcome =
  | "APPLIED"
  | "REFUNDED"
  | "CLOSED"
  | "NOTHING_DUE"
  | "UNKNOWN_PURCHASE"
  | "INVOICE_MISMATCH";

type InvoiceField = "invoice" | "reference" | "amount" | "currency";

export const settlementFailureCodeOf = (error: unknown): string =>
  error instanceof BadGatewayError && error.details?.reason === NOT_CONFIRMED
    ? NOT_CONFIRMED
    : failureCodeOf(error);

const readRecord = (purchaseId: string): Promise<Purchase | null> =>
  withMappedErrors(prisma.purchase.findUnique({ where: { id: purchaseId } }), "Purchase");

const findMismatch = (
  { id, providerRef, amountCents, currency }: Purchase,
  state: PurchaseState,
): InvoiceField | null => {
  if (providerRef !== null && providerRef !== state.providerRef) {
    return "invoice";
  }

  if (state.reference !== id) {
    return "reference";
  }

  if (state.amountCents !== amountCents) {
    return "amount";
  }

  return state.currency === CURRENCY_MAP[currency] ? null : "currency";
};

const refuseInvoice = (
  purchaseId: string,
  providerRef: string,
  field: InvoiceField,
): SettlementOutcome => {
  reportBillingProblem(
    "billing.webhook.mismatch",
    { purchaseId, providerRef, field },
    new InternalServerError("An invoice does not match its purchase"),
  );

  return "INVOICE_MISMATCH";
};

const applyState = async (
  { now }: Pick<SettlementDeps, "now">,
  purchase: Purchase,
  state: PurchaseState,
): Promise<SettlementOutcome> => {
  const { id: purchaseId } = purchase;
  const { status, providerRef } = state;

  if (status === "EXPIRED" || (status === "FAILED" && isPastItsLife(purchase, now()))) {
    await closeOpenPurchase(purchaseId, providerRef);

    return "CLOSED";
  }

  if (status !== "SUCCEEDED" && status !== "REFUNDED") {
    return "NOTHING_DUE";
  }

  const { hasPeriod, isNew } = await recordPayment({ purchaseId, state, now: now() });

  if (hasPeriod) {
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
    : refuseInvoice(purchaseId, state.providerRef, mismatch);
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
  const { state } = reading;
  const mismatch = findMismatch({ ...purchase, providerRef }, state);

  if (mismatch !== null) {
    return refuseInvoice(purchaseId, providerRef, mismatch);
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
    return refuseInvoice(purchaseId, providerRef, "invoice");
  }

  return settleReading(deps, purchase, target, await readStatus(deps, providerRef));
};

export const settleDeclined = async (
  deps: SettlementDeps,
  purchaseId: string,
  providerRef: string,
): Promise<SettlementOutcome> => {
  const purchase = await readRecord(purchaseId);
  const isOverWhileOpen =
    purchase?.stage === "OPEN" &&
    purchase.providerRef === providerRef &&
    isPastItsLife(purchase, deps.now());

  return isOverWhileOpen
    ? settlePayment(deps, { purchaseId, providerRef, toldStatus: null, toldReturnedCents: 0 })
    : "NOTHING_DUE";
};
