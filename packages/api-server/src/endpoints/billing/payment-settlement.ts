import { type Purchase } from "@prisma/client";

import { prisma } from "../../db/client";
import type { PurchaseState } from "../../infrastructure/payment";
import { withMappedErrors } from "../../utils";

import { CHALLENGE, NO_CODE } from "./charge-verdict";
import { isPageOfOrder, noteDecline } from "./order-record";
import { isOrderEndedByDecline, settleOrder } from "./order-settlement";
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
import { closeOpenPurchase } from "./purchase-claim";
import { isPastItsLife } from "./purchase-invoice";
import { findMismatch, refuseInvoice } from "./purchase-mismatch";
import { declineChallengedCharge } from "./renewal-decline";
import {
  closeExpiredCharge,
  closeLatePage,
  isChargeAwaited,
  settleFailedCharge,
} from "./renewal-outcome";
import { finishEventsOfPurchase } from "./webhook-ledger";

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
  { status, providerRef, failureCode }: PurchaseState,
): Promise<SettlementOutcome> => {
  const isDeclined = status === "FAILED";

  if (status === "EXPIRED" || (isDeclined && isPastItsLife(page, now()))) {
    await closeOpenPurchase(page.id, providerRef);

    return "CLOSED";
  }

  await noteDecline(page.id, isDeclined ? (failureCode ?? NO_CODE) : null);

  return "NOTHING_DUE";
};

const applyState = async (
  deps: Pick<SettlementDeps, "now">,
  purchase: Purchase,
  state: PurchaseState,
): Promise<SettlementOutcome> => {
  const { status } = state;

  if (status !== "SUCCEEDED" && status !== "REFUNDED") {
    return purchase.kind === "RENEWAL"
      ? closeUnpaidCharge(deps, purchase, state)
      : closeUnpaidPage(deps, purchase, state);
  }

  return applyMoney(deps, purchase.id, state);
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

  requireShown(state, target);

  const outcome = await applyState(deps, purchase, state);

  await finishIncludedEvents(purchaseId, reading, deps.now());

  return outcome;
};

export const settlePayment = async (
  deps: SettlementDeps,
  target: SettlementTarget,
): Promise<SettlementOutcome> => {
  const { purchaseId, providerRef } = target;
  const purchase = await readRecord(purchaseId);

  if (purchase === null) {
    return settleOrder(deps, target);
  }

  if (purchase.providerRef !== null && purchase.providerRef !== providerRef) {
    return refuseInvoice(purchase, target, "invoice");
  }

  return settleReading(deps, purchase, target, await readStatus(deps, providerRef));
};

const isDeclineAsked = async (
  purchase: Purchase,
  declinedRef: string,
  now: Date,
): Promise<boolean> => {
  const { id, kind, stage, providerRef } = purchase;

  if (kind === "RENEWAL") {
    return isChargeAwaited(stage) && (providerRef === null || providerRef === declinedRef);
  }

  return (
    stage === "OPEN" &&
    providerRef === declinedRef &&
    (isPastItsLife(purchase, now) || (await isPageOfOrder(id)))
  );
};

export const settleDeclined = async (
  deps: SettlementDeps,
  purchaseId: string,
  providerRef: string,
): Promise<SettlementOutcome> => {
  const purchase = await readRecord(purchaseId);
  const isAsked =
    purchase === null
      ? await isOrderEndedByDecline(purchaseId, providerRef, deps.now())
      : await isDeclineAsked(purchase, providerRef, deps.now());

  return isAsked
    ? settlePayment(deps, { purchaseId, providerRef, toldStatus: null, toldReturnedCents: 0 })
    : "NOTHING_DUE";
};
