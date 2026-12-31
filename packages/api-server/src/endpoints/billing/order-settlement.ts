import { type PurchaseOrder } from "@prisma/client";

import { InternalServerError } from "@repo/errors";

import type { PurchaseState } from "../../infrastructure/payment";

import { reportBillingProblem } from "./billing-report";
import { NO_CODE } from "./charge-verdict";
import { closeOrder, markRefunded, noteDecline, pageEndOf, readOrderRecord } from "./order-record";
import {
  applyMoney,
  finishIncludedEvents,
  readStatus,
  requireShown,
  type SettlementDeps,
  type SettlementOutcome,
  type SettlementTarget,
  type StatusReading,
} from "./payment-confirmation";
import { readRefund } from "./payment-refund";
import { isPastItsLife } from "./purchase-invoice";
import { findMismatch, refuseOrderInvoice } from "./purchase-mismatch";
import { finishEventsOfPurchase } from "./webhook-ledger";

const isPageOver = (order: PurchaseOrder, now: Date): boolean =>
  isPastItsLife({ expiresAt: pageEndOf(order) }, now);

const applyFullRefund = async (
  deps: SettlementDeps,
  { id: orderId }: PurchaseOrder,
  state: PurchaseState,
): Promise<SettlementOutcome> => {
  if (await markRefunded(orderId, state.providerRef)) {
    reportBillingProblem(
      "billing.order.refunded_first",
      { orderId },
      new InternalServerError("An order was refunded before its payment was heard of"),
    );

    return "REFUNDED";
  }

  const order = await readOrderRecord(orderId);

  return order?.stage === "PAID" ? applyMoney(deps, orderId, state) : "REFUNDED";
};

const applyUnpaid = async (
  { now }: SettlementDeps,
  order: PurchaseOrder,
  { status, providerRef, failureCode }: PurchaseState,
): Promise<SettlementOutcome> => {
  const isDeclined = status === "FAILED";

  if (status === "EXPIRED" || (isDeclined && isPageOver(order, now()))) {
    await closeOrder(order.id, providerRef);

    return "CLOSED";
  }

  await noteDecline(order.id, isDeclined ? (failureCode ?? NO_CODE) : null);

  return "NOTHING_DUE";
};

const applyToOrder = (
  deps: SettlementDeps,
  order: PurchaseOrder,
  state: PurchaseState,
): Promise<SettlementOutcome> => {
  if (state.status !== "SUCCEEDED" && state.status !== "REFUNDED") {
    return applyUnpaid(deps, order, state);
  }

  return readRefund(state).kind === "FULL"
    ? applyFullRefund(deps, order, state)
    : applyMoney(deps, order.id, state);
};

export const settleOrderReading = async (
  deps: SettlementDeps,
  order: PurchaseOrder,
  target: SettlementTarget,
  reading: StatusReading,
): Promise<SettlementOutcome> => {
  const { purchaseId: orderId, providerRef } = target;
  const { state, readAt } = reading;
  const mismatch = findMismatch({ ...order, providerRef }, state);

  if (mismatch !== null) {
    const outcome = await refuseOrderInvoice(order, providerRef, mismatch);

    await finishEventsOfPurchase(orderId, readAt, deps.now(), "INVOICE_MISMATCH");

    return outcome;
  }

  requireShown(state, target);

  const outcome = await applyToOrder(deps, order, state);

  await finishIncludedEvents(orderId, reading, deps.now());

  return outcome;
};

export const settleOrder = async (
  deps: SettlementDeps,
  target: SettlementTarget,
): Promise<SettlementOutcome> => {
  const { purchaseId: orderId, providerRef } = target;
  const order = await readOrderRecord(orderId);

  if (order === null) {
    return "UNKNOWN_PURCHASE";
  }

  if (order.providerRef !== null && order.providerRef !== providerRef) {
    return refuseOrderInvoice(order, providerRef, "invoice");
  }

  return settleOrderReading(deps, order, target, await readStatus(deps, providerRef));
};

export const isOrderEndedByDecline = async (
  orderId: string,
  declinedRef: string,
  now: Date,
): Promise<boolean> => {
  const order = await readOrderRecord(orderId);

  return order?.stage === "OPEN" && order.providerRef === declinedRef && isPageOver(order, now);
};
