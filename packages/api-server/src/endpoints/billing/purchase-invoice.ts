import { formatPeriod, periodSchema } from "@repo/contracts/common";
import { baseEnv } from "@repo/env/base";
import { AppError, BadGatewayError, ERROR_CODES } from "@repo/errors";
import { logger } from "@repo/shared";

import type {
  CreatePurchaseInput,
  CreatePurchaseResult,
  PaymentPort,
  PurchaseStatus,
} from "../../infrastructure/payment";
import { CURRENCY_MAP } from "../../mappers/common";

import {
  type ClaimedPurchase,
  INVOICE_VALIDITY_SECONDS,
  type OpenPurchase,
} from "./purchase-claim";

export const BILLING_WEBHOOK_PATH = "/api/billing/monobank/webhook";

const RETURN_PATH = "/athlete/profile";
const DESCRIPTION_LOCALE = "en";
const EXPIRY_MARGIN_MS = 30_000;
const MIN_TIME_TO_PAY_MS = 60_000;

type InvoiceReading = "PAYABLE" | "BEING_PAID" | "PAID" | "DECLINED" | "DEAD";

export type InvoiceFate = Exclude<InvoiceReading, "DECLINED">;

const READING_BY_STATUS: Record<PurchaseStatus, InvoiceReading> = {
  AWAITING_PAYMENT: "PAYABLE",
  PROCESSING: "BEING_PAID",
  HELD: "BEING_PAID",
  SUCCEEDED: "PAID",
  FAILED: "DECLINED",
  REFUNDED: "DEAD",
  EXPIRED: "DEAD",
};

const failureCodeOf = (error: unknown): string =>
  error instanceof AppError ? error.code : ERROR_CODES.INTERNAL_SERVER_ERROR;

const platformUrl = (path: string): string =>
  new URL(path, baseEnv.NEXT_PUBLIC_PLATFORM_URL).toString();

const toInvoiceInput = (purchase: ClaimedPurchase): CreatePurchaseInput => {
  const { periodCount, periodUnit, productTitle } = purchase;
  const period = formatPeriod(periodSchema.parse({ periodCount, periodUnit }), DESCRIPTION_LOCALE);

  return {
    amountCents: purchase.amountCents,
    currency: CURRENCY_MAP[purchase.currency],
    reference: purchase.id,
    description: `${productTitle}, ${period}`,
    basketLine: { name: productTitle, code: purchase.productId },
    redirectUrl: platformUrl(RETURN_PATH),
    webhookUrl: platformUrl(BILLING_WEBHOOK_PATH),
    validitySeconds: INVOICE_VALIDITY_SECONDS,
    storeCard: purchase.autoRenew ? { walletId: purchase.userId } : null,
  };
};

export const createInvoice = async (
  payment: PaymentPort,
  purchase: ClaimedPurchase,
): Promise<CreatePurchaseResult> => {
  try {
    return await payment.createPurchase(toInvoiceInput(purchase));
  } catch (error) {
    logger.warn("billing.purchase.invoice_unconfirmed", {
      purchaseId: purchase.id,
      code: failureCodeOf(error),
    });

    throw error;
  }
};

export const removeInvoice = async (
  payment: PaymentPort,
  { id, providerRef }: Pick<OpenPurchase, "id" | "providerRef">,
): Promise<boolean> => {
  try {
    await payment.removePurchase(providerRef);

    return true;
  } catch (error) {
    logger.warn("billing.purchase.invoice_not_removed", {
      purchaseId: id,
      code: failureCodeOf(error),
    });

    return false;
  }
};

const readInvoice = async (
  payment: PaymentPort,
  { providerRef }: OpenPurchase,
): Promise<InvoiceReading> => READING_BY_STATUS[(await payment.fetchPurchase(providerRef)).status];

const isPastItsLife = ({ expiresAt }: OpenPurchase, now: Date): boolean =>
  now.getTime() >= expiresAt.getTime() + EXPIRY_MARGIN_MS;

const hasTimeToPay = ({ expiresAt }: OpenPurchase, now: Date): boolean =>
  expiresAt.getTime() - now.getTime() > MIN_TIME_TO_PAY_MS;

const retireInvoice = async (
  payment: PaymentPort,
  purchase: OpenPurchase,
  wasDeclined: boolean,
  now: () => Date,
): Promise<InvoiceFate> => {
  const isRemoved = await removeInvoice(payment, purchase);
  const reading = await readInvoice(payment, purchase);

  if (reading === "DECLINED" && ((wasDeclined && isRemoved) || isPastItsLife(purchase, now()))) {
    return "DEAD";
  }

  if (reading === "DECLINED" || reading === "PAYABLE") {
    throw new BadGatewayError("monobank did not close the earlier invoice", { id: purchase.id });
  }

  return reading;
};

export const settleInvoice = async (
  payment: PaymentPort,
  purchase: OpenPurchase,
  isSameRequest: boolean,
  now: () => Date,
): Promise<InvoiceFate> => {
  const reading = await readInvoice(payment, purchase);
  const isDeclined = reading === "DECLINED";
  const canHandBack = isSameRequest && hasTimeToPay(purchase, now());

  if (isDeclined || (reading === "PAYABLE" && !canHandBack)) {
    return retireInvoice(payment, purchase, isDeclined, now);
  }

  return reading;
};
