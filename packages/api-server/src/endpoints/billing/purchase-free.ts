import { type Purchase } from "@prisma/client";

import {
  type AlreadyPaidPlan,
  type StartPurchaseRequest,
  type StartPurchaseResponse,
} from "@repo/contracts/billing/purchase";
import { periodSchema } from "@repo/contracts/common";
import { AppError, PurchaseInProgressError } from "@repo/errors";

import { prisma } from "../../db/client";
import { TX_BUDGET_DEFAULT } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";

import { throwServerError } from "./billing-report";
import { applyPayment } from "./paid-period";
import { findPaymentOf, lockAthletePurchases, START_LOCK_WAIT_MS } from "./purchase-claim";
import { deliverPurchase } from "./purchase-delivery";
import { findAlreadyPaidPlans, isFreePrice } from "./purchase-rules";
import { decideSale, readSaleInputs } from "./purchase-sale";

type FreeGrant = { purchaseId: string; alreadyPaid: AlreadyPaidPlan[] };

type FreeTerms = ReturnType<typeof decideSale>["terms"];

const findUndeliveredPurchase = async (
  tx: TxClient,
  userId: string,
  productId: string,
): Promise<Purchase | null> => {
  const undelivered = await tx.purchase.findMany({
    where: { userId, productId, stage: "PAID", deliveredAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  for (const purchase of undelivered) {
    if ((await findPaymentOf(tx, purchase)) !== null) {
      return purchase;
    }
  }

  return null;
};

const writeGrant = async (
  tx: TxClient,
  userId: string,
  terms: FreeTerms,
  now: Date,
): Promise<string> => {
  const { productId, priceId, amountCents, currency, periodCount, periodUnit } = terms;
  const { next, periodStart, periodEnd } = applyPayment(null, {
    kind: "purchase",
    paidAt: now,
    period: periodSchema.parse({ periodCount, periodUnit }),
    autoRenew: false,
  });
  const { id: purchaseId } = await tx.purchase.create({
    data: { ...terms, userId, stage: "PAID", createdAt: now, expiresAt: now },
  });
  const { id: subscriptionId } = await tx.subscription.create({
    data: { ...next, userId, productId, priceId, provider: "FREE" },
  });

  await tx.transaction.create({
    data: {
      userId,
      subscriptionId,
      amountCents,
      currency,
      periodStart,
      periodEnd,
      provider: "FREE",
      kind: "ONE_OFF",
      status: "SUCCEEDED",
      providerTxId: purchaseId,
      idempotencyKey: `free:${userId}:${productId}`,
      paidAt: now,
    },
  });

  return purchaseId;
};

const grantInTx = async (
  tx: TxClient,
  userId: string,
  { priceId, autoRenew }: StartPurchaseRequest,
  now: Date,
): Promise<FreeGrant> => {
  await lockAthletePurchases(tx, userId, START_LOCK_WAIT_MS);

  const inputs = await readSaleInputs(tx, userId, priceId);
  const { price, subscriptions } = inputs;
  const { productId, product } = price;
  const undelivered = await findUndeliveredPurchase(tx, userId, productId);

  if (undelivered !== null) {
    const alreadyPaid = findAlreadyPaidPlans(product.plans, subscriptions, productId, now);

    return { purchaseId: undelivered.id, alreadyPaid };
  }

  if (!isFreePrice(price)) {
    throw new PurchaseInProgressError();
  }

  const { terms, alreadyPaid } = decideSale(inputs, autoRenew, now);

  return { purchaseId: await writeGrant(tx, userId, terms, now), alreadyPaid };
};

const recordGrant = async (
  userId: string,
  request: StartPurchaseRequest,
  now: Date,
): Promise<FreeGrant> => {
  try {
    return await prisma.$transaction(
      (tx) => grantInTx(tx, userId, request, now),
      TX_BUDGET_DEFAULT,
    );
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    return throwServerError(error, "Purchase");
  }
};

export const grantFreeProduct = async (
  userId: string,
  request: StartPurchaseRequest,
  now: Date,
): Promise<StartPurchaseResponse> => {
  const { purchaseId, alreadyPaid } = await recordGrant(userId, request, now);

  await deliverPurchase(purchaseId, now);

  return { pageUrl: null, expiresAt: null, alreadyPaid };
};
