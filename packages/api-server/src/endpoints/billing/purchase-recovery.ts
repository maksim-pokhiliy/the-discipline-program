import { type Purchase } from "@prisma/client";

import { InternalServerError } from "@repo/errors";

import { prisma } from "../../db/client";
import { withMappedErrors } from "../../utils";

import { reportBillingProblem } from "./billing-report";
import {
  isOutage,
  readStatus,
  type SettlementDeps,
  type SettlementOutcome,
  type SettlementTarget,
  settleReading,
  type StatusReading,
} from "./payment-settlement";
import { findPaymentOf } from "./purchase-claim";
import { deliverPurchase } from "./purchase-delivery";
import { readProductsInTheWay } from "./purchase-in-the-way";
import { readUnfinishedMessages, type UnfinishedMessage } from "./webhook-ledger";

const MAX_PURCHASES = 5;

type Work = { purchase: Purchase; told: UnfinishedMessage | undefined } & (
  | { kind: "deliver" }
  | { kind: "settle"; target: SettlementTarget }
);

type FailedRead = "FAILED" | "REJECTED" | "OUTAGE";

type ReadAttempt = { kind: "READ"; reading: StatusReading } | { kind: FailedRead };

type WorkOutcome = SettlementOutcome | FailedRead;

const readUnappliedPurchases = async (
  userId: string,
  askedProductId: string,
  unfinished: UnfinishedMessage[],
): Promise<Purchase[]> => {
  const inTheWay = await readProductsInTheWay(askedProductId);

  return withMappedErrors(
    prisma.purchase.findMany({
      where: {
        userId,
        OR: [
          { stage: "PAID", deliveredAt: null },
          { stage: "OPEN", productId: { notIn: inTheWay } },
          { stage: { not: "OPEN" }, id: { in: unfinished.map(({ purchaseId }) => purchaseId) } },
        ],
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    "Purchase",
  );
};

const tellsOfRefund = ({ toldStatus, toldReturnedCents }: UnfinishedMessage): boolean =>
  toldStatus === "REFUNDED" || toldReturnedCents > 0;

const findToldMessage = (
  { id, providerRef }: Purchase,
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

const findWork = async (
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

const urgencyOf = ({ purchase, told }: Work, askedProductId: string): number => {
  if (purchase.productId === askedProductId) {
    return 0;
  }

  return told === undefined ? 2 : 1;
};

const planWork = async (
  purchases: Purchase[],
  unfinished: UnfinishedMessage[],
  askedProductId: string,
): Promise<Work[]> => {
  const work: Work[] = [];

  for (const purchase of purchases) {
    const found = await findWork(purchase, unfinished);

    if (found !== null) {
      work.push(found);
    }
  }

  work.sort((one, other) => urgencyOf(one, askedProductId) - urgencyOf(other, askedProductId));

  return [
    ...work.filter(({ kind }) => kind === "deliver"),
    ...work.filter(({ kind }) => kind === "settle"),
  ].slice(0, MAX_PURCHASES);
};

const failedReadOf = (error: unknown): FailedRead => {
  if (isOutage(error)) {
    return "OUTAGE";
  }

  return error instanceof InternalServerError ? "REJECTED" : "FAILED";
};

const reportFailure = (purchaseId: string, error: unknown): void =>
  reportBillingProblem("billing.recovery.failed", { purchaseId }, error);

const tryReadStatus = async (
  deps: SettlementDeps,
  { purchaseId, providerRef }: SettlementTarget,
): Promise<ReadAttempt> => {
  try {
    return { kind: "READ", reading: await readStatus(deps, providerRef) };
  } catch (error) {
    reportFailure(purchaseId, error);

    return { kind: failedReadOf(error) };
  }
};

const doWork = async (deps: SettlementDeps, work: Work): Promise<WorkOutcome> => {
  const { purchase } = work;

  try {
    if (work.kind === "deliver") {
      await deliverPurchase(purchase.id, deps.now());

      return "NOTHING_DUE";
    }

    const attempt = await tryReadStatus(deps, work.target);

    return attempt.kind === "READ"
      ? await settleReading(deps, purchase, work.target, attempt.reading)
      : attempt.kind;
  } catch (error) {
    reportFailure(purchase.id, error);

    return "FAILED";
  }
};

const leavesPaymentUnsettled = ({ purchase, told }: Work, outcome: WorkOutcome): boolean =>
  (outcome === "FAILED" || outcome === "OUTAGE") &&
  purchase.stage !== "PAID" &&
  told?.toldStatus === "SUCCEEDED" &&
  told.toldReturnedCents < purchase.amountCents;

export const recoverUnappliedPurchases = async (
  deps: SettlementDeps,
  userId: string,
  askedProductId: string,
): Promise<{ isAskedPaymentProcessing: boolean }> => {
  const unfinished = await readUnfinishedMessages(userId);
  const purchases = await readUnappliedPurchases(userId, askedProductId, unfinished);
  let isAskedPaymentProcessing = false;

  for (const work of await planWork(purchases, unfinished, askedProductId)) {
    const outcome = await doWork(deps, work);

    if (work.purchase.productId === askedProductId) {
      isAskedPaymentProcessing ||= outcome === "APPLIED" || leavesPaymentUnsettled(work, outcome);
    }

    if (outcome === "OUTAGE") {
      break;
    }
  }

  return { isAskedPaymentProcessing };
};
