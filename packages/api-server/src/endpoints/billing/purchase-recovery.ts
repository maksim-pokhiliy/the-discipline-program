import { type Purchase } from "@prisma/client";

import { prisma } from "../../db/client";
import { withMappedErrors } from "../../utils";

import { reportBillingProblem } from "./billing-report";
import { readStatus, type SettlementDeps } from "./payment-confirmation";
import { readProductsInTheWay } from "./purchase-in-the-way";
import {
  askMonobank,
  deliverPaid,
  findWork,
  settleAnswer,
  type Work,
  type WorkResult,
} from "./purchase-work";
import { latePageWhere } from "./renewal-rules";
import { readUnfinishedMessages, type UnfinishedMessage } from "./webhook-ledger";

const MAX_PURCHASES = 5;

const readUnappliedPurchases = async (
  userId: string,
  askedProductId: string,
  unfinished: UnfinishedMessage[],
  now: Date,
): Promise<Purchase[]> => {
  const inTheWay = await readProductsInTheWay(askedProductId);

  return withMappedErrors(
    prisma.purchase.findMany({
      where: {
        userId,
        OR: [
          { stage: "PAID", deliveredAt: null },
          { stage: "OPEN", productId: { notIn: inTheWay } },
          { ...latePageWhere(now), productId: askedProductId },
          { stage: { not: "OPEN" }, id: { in: unfinished.map(({ purchaseId }) => purchaseId) } },
        ],
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    "Purchase",
  );
};

const urgencyOf = ({ purchase, told }: Work, askedProductId: string): number => {
  if (purchase.productId === askedProductId) {
    return told === undefined ? 1 : 0;
  }

  return told === undefined ? 3 : 2;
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
  ].filter(({ purchase }, place) => place < MAX_PURCHASES || purchase.productId === askedProductId);
};

const doWork = async (deps: SettlementDeps, work: Work): Promise<WorkResult> => {
  if (work.kind === "deliver") {
    return deliverPaid(deps, work.purchase);
  }

  const read = await askMonobank(() => readStatus(deps, work.target.providerRef));

  return read.kind === "ANSWERED" ? settleAnswer(deps, work, read.answer) : read;
};

const doReportedWork = async (deps: SettlementDeps, work: Work): Promise<WorkResult> => {
  const result = await doWork(deps, work);

  if (result.kind !== "SETTLED") {
    const { id: purchaseId } = work.purchase;

    reportBillingProblem("billing.recovery.failed", { purchaseId }, result.error);
  }

  return result;
};

const leavesPaymentUnsettled = ({ purchase, told }: Work, { kind }: WorkResult): boolean =>
  (kind === "FAILED" || kind === "UNREADABLE" || kind === "OUTAGE") &&
  purchase.stage !== "PAID" &&
  told?.toldStatus === "SUCCEEDED" &&
  told.toldReturnedCents < purchase.amountCents;

const isJustApplied = (result: WorkResult): boolean =>
  result.kind === "SETTLED" && result.outcome === "APPLIED";

export const recoverUnappliedPurchases = async (
  deps: SettlementDeps,
  userId: string,
  askedProductId: string,
): Promise<{ isAskedPaymentProcessing: boolean }> => {
  const unfinished = await readUnfinishedMessages(userId);
  const purchases = await readUnappliedPurchases(userId, askedProductId, unfinished, deps.now());
  let isAskedPaymentProcessing = false;

  for (const work of await planWork(purchases, unfinished, askedProductId)) {
    const result = await doReportedWork(deps, work);

    if (work.purchase.productId === askedProductId) {
      isAskedPaymentProcessing ||= isJustApplied(result) || leavesPaymentUnsettled(work, result);
    }

    if (result.kind === "OUTAGE") {
      break;
    }
  }

  return { isAskedPaymentProcessing };
};
