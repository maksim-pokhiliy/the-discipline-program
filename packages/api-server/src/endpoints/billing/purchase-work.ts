import { type Purchase } from "@prisma/client";

import { InternalServerError } from "@repo/errors";

import { prisma } from "../../db/client";
import { withMappedErrors } from "../../utils";

import { isAccessRefused } from "./billing-report";
import {
  isOutage,
  NOT_CONFIRMED,
  type SettlementDeps,
  settlementFailureCodeOf,
  type SettlementOutcome,
  type SettlementTarget,
  type StatusReading,
} from "./payment-confirmation";
import { settleReading } from "./payment-settlement";
import { findPaymentOf } from "./purchase-claim";
import { deliverPurchase } from "./purchase-delivery";
import { type UnfinishedMessage } from "./webhook-ledger";

export type SettleWork = {
  kind: "settle";
  purchase: Purchase;
  told: UnfinishedMessage | undefined;
  target: SettlementTarget;
};

export type Work =
  | { kind: "deliver"; purchase: Purchase; told: UnfinishedMessage | undefined }
  | SettleWork;

export type Unanswered = {
  kind: "OUTAGE" | "REFUSED" | "REJECTED" | "UNREADABLE";
  error: unknown;
};

export type WorkResult =
  | { kind: "SETTLED"; outcome: SettlementOutcome }
  | { kind: "FAILED"; error: unknown }
  | Unanswered;

const tellsOfRefund = ({ toldStatus, toldReturnedCents }: UnfinishedMessage): boolean =>
  toldStatus === "REFUNDED" || toldReturnedCents > 0;

export const findToldMessage = (
  { id, providerRef }: Pick<Purchase, "id" | "providerRef">,
  unfinished: UnfinishedMessage[],
): UnfinishedMessage | undefined => {
  const told = unfinished
    .filter(
      (invoice) =>
        invoice.purchaseId === id && (providerRef === null || invoice.providerRef === providerRef),
    )
    .sort((one, other) => other.toldReturnedCents - one.toldReturnedCents);

  return told.find(({ toldStatus }) => toldStatus === "REFUNDED") ?? told[0];
};

export const findWork = async (
  purchase: Purchase,
  unfinished: UnfinishedMessage[],
): Promise<Work | null> => {
  const { id: purchaseId, stage, deliveredAt } = purchase;
  const told = findToldMessage(purchase, unfinished);
  const isUndelivered = stage === "PAID" && deliveredAt === null;
  const isRefundTold = told !== undefined && tellsOfRefund(told);

  const isDeliverable =
    isUndelivered &&
    !isRefundTold &&
    (await withMappedErrors(findPaymentOf(prisma, purchase), "Payment")) !== null;

  if (isDeliverable) {
    return { kind: "deliver", purchase, told };
  }

  const providerRef = purchase.providerRef ?? told?.providerRef;

  if (providerRef === undefined) {
    return null;
  }

  const target: SettlementTarget = {
    purchaseId,
    providerRef,
    toldStatus: told?.toldStatus ?? null,
    toldReturnedCents: told?.toldReturnedCents ?? 0,
  };

  return { kind: "settle", purchase, told, target };
};

const unansweredKindOf = (error: unknown): Unanswered["kind"] => {
  if (isOutage(error)) {
    return "OUTAGE";
  }

  if (isAccessRefused(error)) {
    return "REFUSED";
  }

  return error instanceof InternalServerError ? "REJECTED" : "UNREADABLE";
};

export const askMonobank = async <Answer>(
  question: () => Promise<Answer>,
): Promise<{ kind: "ANSWERED"; answer: Answer } | Unanswered> => {
  try {
    return { kind: "ANSWERED", answer: await question() };
  } catch (error) {
    return { kind: unansweredKindOf(error), error };
  }
};

export const deliverPaid = async (
  { now }: SettlementDeps,
  { id }: Purchase,
): Promise<WorkResult> => {
  try {
    await deliverPurchase(id, now());

    return { kind: "SETTLED", outcome: "NOTHING_DUE" };
  } catch (error) {
    return { kind: "FAILED", error };
  }
};

export const tryToSettle = async (
  settle: () => Promise<SettlementOutcome>,
): Promise<WorkResult> => {
  try {
    return { kind: "SETTLED", outcome: await settle() };
  } catch (error) {
    const isBehind = settlementFailureCodeOf(error) === NOT_CONFIRMED;

    return { kind: isBehind ? "UNREADABLE" : "FAILED", error };
  }
};

export const settleAnswer = (
  deps: SettlementDeps,
  { purchase, target }: SettleWork,
  reading: StatusReading,
): Promise<WorkResult> => tryToSettle(() => settleReading(deps, purchase, target, reading));
