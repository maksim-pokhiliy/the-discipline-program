import { type Price } from "@prisma/client";

import {
  type AlreadyPaidPlan,
  type StartPurchaseRequest,
  type StartPurchaseResponse,
} from "@repo/contracts/billing/purchase";
import {
  AlreadyCoveredError,
  AlreadySubscribedError,
  NotFoundError,
  NotForSaleError,
  PaymentProcessingError,
  PurchaseInProgressError,
} from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import type { CreatePurchaseResult, PaymentPort } from "../../infrastructure/payment";
import { withMappedErrors } from "../../utils";

import { readGraceTerms } from "./grace-terms";
import { type SettlementDeps } from "./payment-confirmation";
import {
  type ClaimedPurchase,
  type ClaimOutcome,
  claimPurchase,
  linkOpenPage,
  movePurchase,
  type OrderToLink,
} from "./purchase-claim";
import { grantFreeProduct } from "./purchase-free";
import { readOpenPurchasesInTheWay } from "./purchase-in-the-way";
import { athleteProfileUrl, createInvoice, removeInvoice } from "./purchase-invoice";
import { settlePages, settlePurchasesInTheWay } from "./purchase-page-settlement";
import { recoverUnappliedPurchases } from "./purchase-recovery";
import { isFreePrice } from "./purchase-rules";

const MAX_ROUNDS = 3;

export type BillingPurchaseDeps = {
  getPayment: () => PaymentPort;
  now?: (() => Date) | undefined;
};

type OrderToOpen = OrderToLink & { redirectUrl: string };

export type BillingPurchaseApi = {
  start(
    userId: string,
    request: StartPurchaseRequest,
    order?: OrderToOpen,
  ): Promise<StartPurchaseResponse>;
};

const openInvoice = async (
  payment: PaymentPort,
  purchase: ClaimedPurchase,
  redirectUrl: string,
): Promise<CreatePurchaseResult> => {
  try {
    return await createInvoice(payment, purchase, {
      redirectUrl,
      walletId: purchase.userId,
    });
  } catch (error) {
    await movePurchase(purchase.id, { from: "CLAIMED", to: { stage: "UNCONFIRMED" } });

    throw error;
  }
};

const openPage = async (
  payment: PaymentPort,
  purchase: ClaimedPurchase,
  alreadyPaid: AlreadyPaidPlan[],
  returnUrl: string,
): Promise<StartPurchaseResponse> => {
  const { id, productId, kind, expiresAt } = purchase;
  const { providerRef, redirectUrl: pageUrl } = await openInvoice(payment, purchase, returnUrl);
  const isPublished = await movePurchase(id, {
    from: "CLAIMED",
    to: { stage: "OPEN", providerRef, pageUrl },
  });

  if (!isPublished) {
    logger.warn("billing.purchase.answer_too_late", { purchaseId: id });
    await removeInvoice(payment, { id, providerRef });

    throw new PurchaseInProgressError();
  }

  logger.info("billing.purchase.opened", { purchaseId: id, productId, kind });

  return { pageUrl, expiresAt, alreadyPaid };
};

const isSaleRefusal = (error: unknown): boolean =>
  error instanceof AlreadySubscribedError ||
  error instanceof NotForSaleError ||
  error instanceof AlreadyCoveredError;

const isPaid = async (id: string): Promise<boolean> => {
  const purchase = await withMappedErrors(
    prisma.purchase.findUnique({ where: { id }, select: { stage: true } }),
    "Purchase",
  );

  return purchase?.stage === "PAID";
};

const settleBehindRefusal = async (
  deps: SettlementDeps,
  userId: string,
  productId: string,
): Promise<void> => {
  const different = await readOpenPurchasesInTheWay(userId, productId);
  const { problems } = await settlePages(deps, { same: null, different });

  for (const { purchaseId, error } of problems) {
    if (error instanceof PaymentProcessingError || (await isPaid(purchaseId))) {
      throw new PaymentProcessingError();
    }
  }
};

const claimOrSettle = async (
  deps: SettlementDeps,
  userId: string,
  productId: string,
  request: StartPurchaseRequest,
  order: OrderToOpen | undefined,
): Promise<ClaimOutcome> => {
  try {
    return await claimPurchase(userId, request, deps.now, order);
  } catch (error) {
    if (isSaleRefusal(error)) {
      await settleBehindRefusal(deps, userId, productId);
    }

    throw error;
  }
};

const readPrice = (priceId: string): Promise<Pick<Price, "amountCents" | "productId"> | null> =>
  withMappedErrors(
    prisma.price.findUnique({
      where: { id: priceId },
      select: { amountCents: true, productId: true },
    }),
    "Price",
  );

const isGranted = async (
  userId: string,
  price: Pick<Price, "amountCents" | "productId">,
  now: Date,
): Promise<boolean> => {
  const { productId } = price;

  return (
    isFreePrice(price) &&
    (await withMappedErrors(readGraceTerms(prisma, { userId, productId }, now), "Subscription")) ===
      null
  );
};

const startPricedPurchase = async (
  deps: SettlementDeps,
  userId: string,
  productId: string,
  request: StartPurchaseRequest,
  order: OrderToOpen | undefined,
): Promise<StartPurchaseResponse> => {
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const claim = await claimOrSettle(deps, userId, productId, request, order);

    if (claim.kind === "claimed") {
      const returnUrl = order?.redirectUrl ?? athleteProfileUrl();

      return openPage(deps.payment, claim.purchase, claim.alreadyPaid, returnUrl);
    }

    const { isSamePayable } = await settlePurchasesInTheWay(deps, claim);

    if (claim.same !== null && isSamePayable) {
      const { id, pageUrl, expiresAt } = claim.same;

      if (order !== undefined) {
        await linkOpenPage(order, userId, id);
      }

      return { pageUrl, expiresAt, alreadyPaid: claim.alreadyPaid };
    }
  }

  throw new PurchaseInProgressError();
};

export const createBillingPurchaseApi = ({
  getPayment,
  now = () => new Date(),
}: BillingPurchaseDeps): BillingPurchaseApi => ({
  start: async (userId, request, order) => {
    const price = await readPrice(request.priceId);

    if (price !== null && (await isGranted(userId, price, now()))) {
      return grantFreeProduct(userId, request, now());
    }

    const deps = { payment: getPayment(), now };

    if (price === null) {
      throw new NotFoundError("Price not found");
    }

    const { productId } = price;
    const { isAskedPaymentProcessing } = await recoverUnappliedPurchases(deps, userId, productId);

    if (isAskedPaymentProcessing) {
      throw new PaymentProcessingError();
    }

    return startPricedPurchase(deps, userId, productId, request, order);
  },
});
