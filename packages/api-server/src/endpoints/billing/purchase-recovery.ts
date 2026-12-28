import { type Prisma } from "@prisma/client";

import { prisma } from "../../db/client";

import { reportBillingProblem } from "./billing-report";
import { type SettlementDeps, type SettlementOutcome, settlePayment } from "./payment-settlement";
import { findPaymentOf, readProductsInTheWay } from "./purchase-claim";
import { deliverPurchase } from "./purchase-delivery";
import { readUnfinishedInvoices, type UnfinishedInvoice } from "./webhook-ledger";

const MAX_PURCHASES = 5;

const unappliedPurchaseSelect = {
  id: true,
  productId: true,
  stage: true,
  autoRenew: true,
  providerRef: true,
  deliveredAt: true,
} satisfies Prisma.PurchaseSelect;

type UnappliedPurchase = Prisma.PurchaseGetPayload<{ select: typeof unappliedPurchaseSelect }>;

const readUnappliedPurchases = async (
  userId: string,
  askedProductId: string,
  unfinished: UnfinishedInvoice[],
): Promise<UnappliedPurchase[]> => {
  const askedPlans = await prisma.productPlan.findMany({
    where: { productId: askedProductId },
    select: { planId: true },
  });
  const inTheWay = await readProductsInTheWay(prisma, askedProductId, askedPlans);

  return prisma.purchase.findMany({
    where: {
      userId,
      OR: [
        { stage: "PAID", deliveredAt: null },
        { stage: "OPEN", productId: { notIn: inTheWay } },
        {
          stage: { not: "OPEN" },
          id: { in: unfinished.map(({ purchaseId }) => purchaseId) },
        },
      ],
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: MAX_PURCHASES,
    select: unappliedPurchaseSelect,
  });
};

const findToldInvoice = (
  { id, providerRef }: UnappliedPurchase,
  unfinished: UnfinishedInvoice[],
): UnfinishedInvoice | undefined => {
  const told = unfinished.filter(
    (invoice) =>
      invoice.purchaseId === id && (providerRef === null || invoice.providerRef === providerRef),
  );

  return told.find(({ toldStatus }) => toldStatus === "REFUNDED") ?? told[0];
};

const recoverPurchase = async (
  deps: SettlementDeps,
  purchase: UnappliedPurchase,
  unfinished: UnfinishedInvoice[],
): Promise<SettlementOutcome> => {
  const { id: purchaseId, stage, deliveredAt } = purchase;
  const isUndelivered = stage === "PAID" && deliveredAt === null;

  if (isUndelivered && (await findPaymentOf(prisma, purchase)) !== null) {
    await deliverPurchase(purchaseId, deps.now());

    return "NOTHING_DUE";
  }

  const told = findToldInvoice(purchase, unfinished);
  const providerRef = purchase.providerRef ?? told?.providerRef;

  return providerRef === undefined
    ? "NOTHING_DUE"
    : settlePayment(deps, { purchaseId, providerRef, toldStatus: told?.toldStatus ?? null });
};

export const recoverUnappliedPurchases = async (
  deps: SettlementDeps,
  userId: string,
  askedProductId: string,
): Promise<{ isAskedProductPaid: boolean }> => {
  const unfinished = await readUnfinishedInvoices(userId);
  const purchases = await readUnappliedPurchases(userId, askedProductId, unfinished);
  let isAskedProductPaid = false;

  for (const purchase of purchases) {
    try {
      const outcome = await recoverPurchase(deps, purchase, unfinished);

      isAskedProductPaid ||= outcome === "APPLIED" && purchase.productId === askedProductId;
    } catch (error) {
      reportBillingProblem("billing.recovery.failed", { purchaseId: purchase.id }, error);
      break;
    }
  }

  return { isAskedProductPaid };
};
