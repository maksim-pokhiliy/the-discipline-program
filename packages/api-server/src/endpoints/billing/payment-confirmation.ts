import { BadGatewayError, TimeoutError } from "@repo/errors";

import type { PaymentPort, PurchaseState, PurchaseStatus } from "../../infrastructure/payment";

import { failureCodeOf } from "./billing-report";
import { recordPayment } from "./payment-record";
import { readRefund } from "./payment-refund";
import { deliverPurchase } from "./purchase-delivery";
import { finishEventsOfPurchase, readUnfinishedMessagesAbout } from "./webhook-ledger";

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

type ToldState = Pick<SettlementTarget, "toldStatus" | "toldReturnedCents">;

export const settlementFailureCodeOf = (error: unknown): string =>
  error instanceof BadGatewayError && error.details?.reason === NOT_CONFIRMED
    ? NOT_CONFIRMED
    : failureCodeOf(error);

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

const isShownBy = (state: PurchaseState, { toldStatus, toldReturnedCents }: ToldState): boolean => {
  const refund = readRefund(state);
  const returnedCents = refund.kind === "NONE" ? 0 : refund.returnedCents;
  const isStatusShown = toldStatus === null || PROGRESS[state.status] >= PROGRESS[toldStatus];

  return isStatusShown && returnedCents >= toldReturnedCents;
};

export const requireShown = (state: PurchaseState, target: SettlementTarget): void => {
  if (!isShownBy(state, target)) {
    throw new BadGatewayError("monobank does not confirm the payment yet", {
      reason: NOT_CONFIRMED,
      purchaseId: target.purchaseId,
    });
  }
};

export const applyMoney = async (
  { now }: Pick<SettlementDeps, "now">,
  purchaseId: string,
  state: PurchaseState,
): Promise<SettlementOutcome> => {
  const { hasPeriod, isNew, isRenewal } = await recordPayment({ purchaseId, state, now: now() });

  if (hasPeriod && !isRenewal) {
    await deliverPurchase(purchaseId, now());
  }

  if (readRefund(state).kind === "FULL") {
    return "REFUNDED";
  }

  return isNew ? "APPLIED" : "NOTHING_DUE";
};

export const finishIncludedEvents = async (
  purchaseId: string,
  { state, readAt }: StatusReading,
  now: Date,
): Promise<void> => {
  const isEveryMessageShown = (await readUnfinishedMessagesAbout(purchaseId))
    .filter((told) => told.providerRef === state.providerRef)
    .every((told) => isShownBy(state, told));

  if (isEveryMessageShown) {
    await finishEventsOfPurchase(purchaseId, readAt, now);
  }
};
