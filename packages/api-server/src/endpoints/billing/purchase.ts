import {
  type AlreadyPaidPlan,
  type StartPurchaseRequest,
  type StartPurchaseResponse,
} from "@repo/contracts/billing/purchase";
import { PaymentProcessingError, PurchaseInProgressError } from "@repo/errors";
import { logger } from "@repo/shared";

import type { CreatePurchaseResult, PaymentPort } from "../../infrastructure/payment";

import {
  type ClaimedPurchase,
  claimPurchase,
  movePurchase,
  type OpenPurchase,
} from "./purchase-claim";
import { createInvoice, removeInvoice, settleInvoice } from "./purchase-invoice";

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

const settleOpenPurchase = async (
  payment: PaymentPort,
  purchase: OpenPurchase,
  isSameRequest: boolean,
  now: () => Date,
): Promise<"PAYABLE" | "DEAD"> => {
  const { fate } = await settleInvoice(payment, purchase, isSameRequest, now);

  switch (fate) {
    case "PAYABLE":
      return fate;
    case "DEAD":
      await movePurchase(purchase.id, { from: "OPEN", to: { stage: "CLOSED" } });

      return fate;
    case "PAID":
      await movePurchase(purchase.id, { from: "OPEN", to: { stage: "PAID" } });

      throw new PaymentProcessingError();
    case "BEING_PAID":
      throw new PaymentProcessingError();
  }
};

export const createBillingPurchaseApi = ({
  getPayment,
  now = () => new Date(),
}: BillingPurchaseDeps): BillingPurchaseApi => ({
  start: async (userId, request) => {
    const payment = getPayment();

    for (let round = 0; round < MAX_ROUNDS; round++) {
      const claim = await claimPurchase(userId, request, now);

      if (claim.kind === "claimed") {
        return openPage(payment, claim.purchase, claim.alreadyPaid);
      }

      for (const purchase of claim.different) {
        await settleOpenPurchase(payment, purchase, false, now);
      }

      if (claim.same === null) {
        continue;
      }

      if ((await settleOpenPurchase(payment, claim.same, true, now)) === "PAYABLE") {
        const { pageUrl, expiresAt } = claim.same;

        return { pageUrl, expiresAt, alreadyPaid: claim.alreadyPaid };
      }
    }

    throw new PurchaseInProgressError();
  },
});
