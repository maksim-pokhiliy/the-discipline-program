import { type Price } from "@prisma/client";

import {
  type AlreadyPaidPlan,
  type StartPurchaseRequest,
  type StartPurchaseResponse,
} from "@repo/contracts/billing/purchase";
import { NotFoundError, PaymentProcessingError, PurchaseInProgressError } from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import type {
  CreatePurchaseResult,
  PaymentPort,
  PurchaseState,
} from "../../infrastructure/payment";

import { applyInvoiceState, type SettlementDeps } from "./payment-settlement";
import {
  type ClaimedPurchase,
  claimPurchase,
  movePurchase,
  type OpenPurchase,
} from "./purchase-claim";
import { grantFreeProduct } from "./purchase-free";
import { createInvoice, removeInvoice, settleInvoice } from "./purchase-invoice";
import { recoverUnappliedPurchases } from "./purchase-recovery";
import { isFreePrice } from "./purchase-rules";

const MAX_ROUNDS = 3;

export type BillingPurchaseDeps = {
  getPayment: () => PaymentPort;
  now?: (() => Date) | undefined;
};

export type BillingPurchaseApi = {
  start(userId: string, request: StartPurchaseRequest): Promise<StartPurchaseResponse>;
};

const openInvoice = async (
  payment: PaymentPort,
  purchase: ClaimedPurchase,
): Promise<CreatePurchaseResult> => {
  try {
    return await createInvoice(payment, purchase);
  } catch (error) {
    await movePurchase(purchase.id, { from: "CLAIMED", to: { stage: "UNCONFIRMED" } });

    throw error;
  }
};

const openPage = async (
  payment: PaymentPort,
  purchase: ClaimedPurchase,
  alreadyPaid: AlreadyPaidPlan[],
): Promise<StartPurchaseResponse> => {
  const { id, productId, kind, expiresAt } = purchase;
  const { providerRef, redirectUrl: pageUrl } = await openInvoice(payment, purchase);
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

const applyMovedMoney = async (
  deps: SettlementDeps,
  { id }: OpenPurchase,
  state: PurchaseState,
): Promise<void> => {
  const outcome = await applyInvoiceState(deps, id, state);

  if (outcome === "APPLIED" || outcome === "INVOICE_MISMATCH") {
    throw new PaymentProcessingError();
  }
};

const settleOpenPurchase = async (
  deps: SettlementDeps,
  purchase: OpenPurchase,
  isSameRequest: boolean,
): Promise<"PAYABLE" | "SETTLED"> => {
  const { id, providerRef } = purchase;
  const { fate, state } = await settleInvoice(deps.payment, purchase, isSameRequest, deps.now);

  switch (fate) {
    case "PAYABLE":
      return fate;
    case "DEAD":
      if (state.status === "REFUNDED") {
        await applyMovedMoney(deps, purchase, state);
      } else {
        await movePurchase(id, { from: "OPEN", providerRef, to: { stage: "CLOSED" } });
      }

      return "SETTLED";
    case "PAID":
      await applyMovedMoney(deps, purchase, state);

      return "SETTLED";
    case "BEING_PAID":
      throw new PaymentProcessingError();
  }
};

const readPrice = (priceId: string): Promise<Pick<Price, "amountCents" | "productId"> | null> =>
  prisma.price.findUnique({
    where: { id: priceId },
    select: { amountCents: true, productId: true },
  });

const startPricedPurchase = async (
  deps: SettlementDeps,
  userId: string,
  request: StartPurchaseRequest,
): Promise<StartPurchaseResponse> => {
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const claim = await claimPurchase(userId, request, deps.now);

    if (claim.kind === "claimed") {
      return openPage(deps.payment, claim.purchase, claim.alreadyPaid);
    }

    for (const purchase of claim.different) {
      await settleOpenPurchase(deps, purchase, false);
    }

    if (claim.same === null) {
      continue;
    }

    if ((await settleOpenPurchase(deps, claim.same, true)) === "PAYABLE") {
      const { pageUrl, expiresAt } = claim.same;

      return { pageUrl, expiresAt, alreadyPaid: claim.alreadyPaid };
    }
  }

  throw new PurchaseInProgressError();
};

export const createBillingPurchaseApi = ({
  getPayment,
  now = () => new Date(),
}: BillingPurchaseDeps): BillingPurchaseApi => ({
  start: async (userId, request) => {
    const price = await readPrice(request.priceId);

    if (price !== null && isFreePrice(price)) {
      return grantFreeProduct(userId, request, now());
    }

    const deps = { payment: getPayment(), now };

    if (price === null) {
      throw new NotFoundError("Price not found");
    }

    const { isAskedProductPaid } = await recoverUnappliedPurchases(deps, userId, price.productId);

    if (isAskedProductPaid) {
      throw new PaymentProcessingError();
    }

    return startPricedPurchase(deps, userId, request);
  },
});
