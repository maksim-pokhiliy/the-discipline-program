import { type Purchase } from "@prisma/client";

import { BadGatewayError, InternalServerError } from "@repo/errors";

import { prisma } from "../../db/client";
import type { PaymentPort, PurchaseState, PurchaseStatus } from "../../infrastructure/payment";
import { CURRENCY_MAP } from "../../mappers/common";

import { failureCodeOf, reportBillingProblem } from "./billing-report";
import { recordPayment } from "./payment-record";
import { readRefund } from "./payment-refund";
import { movePurchase } from "./purchase-claim";
import { deliverPurchase } from "./purchase-delivery";
import { finishEventsOfPurchase, readUnfinishedInvoices } from "./webhook-ledger";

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
};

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
  prisma.purchase.findUnique({ where: { id: purchaseId } });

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
  purchaseId: string,
  state: PurchaseState,
): Promise<SettlementOutcome> => {
  const { status, providerRef } = state;

  if (status === "EXPIRED") {
    await movePurchase(purchaseId, { from: "OPEN", providerRef, to: { stage: "CLOSED" } });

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
    ? applyState(deps, purchaseId, state)
    : refuseInvoice(purchaseId, state.providerRef, mismatch);
};

const finishIncludedEvents = async (
  { id: purchaseId, userId }: Purchase,
  { status, providerRef }: PurchaseState,
  readAt: Date,
  now: Date,
): Promise<void> => {
  const unfinished = await readUnfinishedInvoices(userId);
  const isRefundUnseen =
    status !== "REFUNDED" &&
    unfinished.some(
      (invoice) =>
        invoice.purchaseId === purchaseId &&
        invoice.providerRef === providerRef &&
        invoice.toldStatus === "REFUNDED",
    );

  if (!isRefundUnseen) {
    await finishEventsOfPurchase(purchaseId, readAt, now);
  }
};

export const settlePayment = async (
  deps: SettlementDeps,
  { purchaseId, providerRef, toldStatus }: SettlementTarget,
): Promise<SettlementOutcome> => {
  const { payment, now } = deps;
  const purchase = await readRecord(purchaseId);

  if (purchase === null) {
    return "UNKNOWN_PURCHASE";
  }

  if (purchase.providerRef !== null && purchase.providerRef !== providerRef) {
    return refuseInvoice(purchaseId, providerRef, "invoice");
  }

  const readAt = now();
  const state = await payment.fetchPurchase(providerRef);
  const mismatch = findMismatch({ ...purchase, providerRef }, state);

  if (mismatch !== null) {
    return refuseInvoice(purchaseId, providerRef, mismatch);
  }

  if (toldStatus !== null && PROGRESS[state.status] < PROGRESS[toldStatus]) {
    throw new BadGatewayError("monobank does not confirm the payment yet", {
      reason: NOT_CONFIRMED,
      purchaseId,
    });
  }

  const outcome = await applyState(deps, purchaseId, state);

  await finishIncludedEvents(purchase, state, readAt, now());

  return outcome;
};
