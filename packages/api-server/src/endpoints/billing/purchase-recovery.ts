import { type Purchase } from "@prisma/client";

import { BadGatewayError, TimeoutError } from "@repo/errors";

import { prisma } from "../../db/client";

import { reportBillingProblem } from "./billing-report";
import {
  type InvoiceReading,
  readInvoice,
  type SettlementDeps,
  type SettlementOutcome,
  type SettlementTarget,
  settleReading,
} from "./payment-settlement";
import { findPaymentOf } from "./purchase-claim";
import { deliverPurchase } from "./purchase-delivery";
import { readProductsInTheWay } from "./purchase-in-the-way";
import { readUnfinishedInvoices, type UnfinishedInvoice } from "./webhook-ledger";

const MAX_PURCHASES = 5;

type Work =
  | { kind: "deliver"; purchase: Purchase }
  | { kind: "settle"; purchase: Purchase; target: SettlementTarget };

type ReadAttempt = { kind: "READ"; reading: InvoiceReading } | { kind: "FAILED" | "OUTAGE" };

type WorkOutcome = SettlementOutcome | "FAILED" | "OUTAGE";

const readUnappliedPurchases = async (
  userId: string,
  askedProductId: string,
  unfinished: UnfinishedInvoice[],
): Promise<Purchase[]> =>
  prisma.purchase.findMany({
    where: {
      userId,
      OR: [
        { stage: "PAID", deliveredAt: null },
        { stage: "OPEN", productId: { notIn: await readProductsInTheWay(askedProductId) } },
        { stage: { not: "OPEN" }, id: { in: unfinished.map(({ purchaseId }) => purchaseId) } },
      ],
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

const tellsOfRefund = ({ toldStatus, toldReturnedCents }: UnfinishedInvoice): boolean =>
  toldStatus === "REFUNDED" || toldReturnedCents > 0;

const findToldInvoice = (
  { id, providerRef }: Purchase,
  unfinished: UnfinishedInvoice[],
): UnfinishedInvoice | undefined => {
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
  unfinished: UnfinishedInvoice[],
): Promise<Work | null> => {
  const { id: purchaseId, stage, deliveredAt } = purchase;
  const told = findToldInvoice(purchase, unfinished);
  const isUndelivered = stage === "PAID" && deliveredAt === null;
  const isRefundTold = told !== undefined && tellsOfRefund(told);

  if (isUndelivered && !isRefundTold && (await findPaymentOf(prisma, purchase)) !== null) {
    return { kind: "deliver", purchase };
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

  return { kind: "settle", purchase, target };
};

const planWork = async (
  purchases: Purchase[],
  unfinished: UnfinishedInvoice[],
): Promise<Work[]> => {
  const work: Work[] = [];

  for (const purchase of purchases) {
    const found = await findWork(purchase, unfinished);

    if (found !== null) {
      work.push(found);
    }
  }

  return [
    ...work.filter(({ kind }) => kind === "deliver"),
    ...work.filter(({ kind }) => kind === "settle"),
  ].slice(0, MAX_PURCHASES);
};

const isOutage = (error: unknown): boolean =>
  error instanceof TimeoutError ||
  (error instanceof BadGatewayError && error.details?.issues === undefined);

const reportFailure = (purchaseId: string, error: unknown): void =>
  reportBillingProblem("billing.recovery.failed", { purchaseId }, error);

const tryReadInvoice = async (
  deps: SettlementDeps,
  { purchaseId, providerRef }: SettlementTarget,
): Promise<ReadAttempt> => {
  try {
    return { kind: "READ", reading: await readInvoice(deps, providerRef) };
  } catch (error) {
    reportFailure(purchaseId, error);

    return { kind: isOutage(error) ? "OUTAGE" : "FAILED" };
  }
};

const doWork = async (deps: SettlementDeps, work: Work): Promise<WorkOutcome> => {
  const { purchase } = work;

  try {
    if (work.kind === "deliver") {
      await deliverPurchase(purchase.id, deps.now());

      return "NOTHING_DUE";
    }

    const attempt = await tryReadInvoice(deps, work.target);

    return attempt.kind === "READ"
      ? await settleReading(deps, purchase, work.target, attempt.reading)
      : attempt.kind;
  } catch (error) {
    reportFailure(purchase.id, error);

    return "FAILED";
  }
};

export const recoverUnappliedPurchases = async (
  deps: SettlementDeps,
  userId: string,
  askedProductId: string,
): Promise<{ isAskedProductPaid: boolean }> => {
  const unfinished = await readUnfinishedInvoices(userId);
  const purchases = await readUnappliedPurchases(userId, askedProductId, unfinished);
  let isAskedProductPaid = false;

  for (const work of await planWork(purchases, unfinished)) {
    const outcome = await doWork(deps, work);

    if (outcome === "OUTAGE") {
      break;
    }

    isAskedProductPaid ||= outcome === "APPLIED" && work.purchase.productId === askedProductId;
  }

  return { isAskedProductPaid };
};
