import { formatPeriod, periodSchema } from "@repo/contracts/common";
import { baseEnv } from "@repo/env/base";
import { logger } from "@repo/shared";

import type {
  ChargeStoredCardInput,
  CreatePurchaseInput,
  CreatePurchaseResult,
  PaymentPort,
  PurchaseState,
  PurchaseStatus,
} from "../../infrastructure/payment";
import { CURRENCY_MAP } from "../../mappers/common";

import { failureCodeOf } from "./billing-report";
import { type ClaimedPurchase, INVOICE_VALIDITY_SECONDS } from "./purchase-claim";
import { type OpenPurchase } from "./purchase-in-the-way";

export const BILLING_WEBHOOK_PATH = "/api/billing/monobank/webhook";
export const EXPIRY_MARGIN_MS = 30_000;

const PROFILE_PATH = "/athlete/profile";
const DESCRIPTION_LOCALE = "en";
const MIN_TIME_TO_PAY_MS = 60_000;

type InvoiceReading = "PAYABLE" | "BEING_PAID" | "PAID" | "DECLINED" | "DEAD";

export type InvoiceFate = Exclude<InvoiceReading, "DECLINED"> | "NOT_CLOSED";

export type InvoiceSubject = Pick<
  ClaimedPurchase,
  | "id"
  | "productId"
  | "productTitle"
  | "autoRenew"
  | "amountCents"
  | "currency"
  | "periodCount"
  | "periodUnit"
>;

type InvoicePage = { redirectUrl: string; walletId: string };

export type SettledInvoice = { fate: InvoiceFate; state: PurchaseState };

const READING_BY_STATUS: Record<PurchaseStatus, InvoiceReading> = {
  AWAITING_PAYMENT: "PAYABLE",
  PROCESSING: "BEING_PAID",
  HELD: "BEING_PAID",
  SUCCEEDED: "PAID",
  FAILED: "DECLINED",
  REFUNDED: "DEAD",
  EXPIRED: "DEAD",
};

export const platformUrl = (path: string, language?: string): string => {
  const url = new URL(path, baseEnv.NEXT_PUBLIC_PLATFORM_URL);

  if (language !== undefined) {
    url.searchParams.set("lang", language);
  }

  return url.toString();
};

export const athleteProfileUrl = (language?: string): string => platformUrl(PROFILE_PATH, language);

const toPaymentInput = (purchase: InvoiceSubject): Omit<ChargeStoredCardInput, "cardToken"> => {
  const { periodCount, periodUnit, productTitle } = purchase;
  const period = formatPeriod(periodSchema.parse({ periodCount, periodUnit }), DESCRIPTION_LOCALE);

  return {
    amountCents: purchase.amountCents,
    currency: CURRENCY_MAP[purchase.currency],
    reference: purchase.id,
    description: `${productTitle}, ${period}`,
    basketLine: { name: productTitle, code: purchase.productId },
    webhookUrl: platformUrl(BILLING_WEBHOOK_PATH),
  };
};

const toInvoiceInput = (
  purchase: InvoiceSubject,
  { redirectUrl, walletId }: InvoicePage,
): CreatePurchaseInput => ({
  ...toPaymentInput(purchase),
  redirectUrl,
  validitySeconds: INVOICE_VALIDITY_SECONDS,
  storeCard: purchase.autoRenew ? { walletId } : null,
});

export const toChargeInput = (
  purchase: ClaimedPurchase,
  cardToken: string,
): ChargeStoredCardInput => ({
  ...toPaymentInput(purchase),
  cardToken,
  ...(purchase.startedBy === "ATHLETE" ? { customerReturnUrl: athleteProfileUrl() } : {}),
});

export const createInvoice = async (
  payment: PaymentPort,
  purchase: InvoiceSubject,
  page: InvoicePage,
): Promise<CreatePurchaseResult> => {
  try {
    return await payment.createPurchase(toInvoiceInput(purchase, page));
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
): Promise<{ reading: InvoiceReading; state: PurchaseState }> => {
  const state = await payment.fetchPurchase(providerRef);

  return { reading: READING_BY_STATUS[state.status], state };
};

export const isPastItsLife = ({ expiresAt }: Pick<OpenPurchase, "expiresAt">, now: Date): boolean =>
  now.getTime() >= expiresAt.getTime() + EXPIRY_MARGIN_MS;

const hasTimeToPay = ({ expiresAt }: OpenPurchase, now: Date): boolean =>
  expiresAt.getTime() - now.getTime() > MIN_TIME_TO_PAY_MS;

const retireInvoice = async (
  payment: PaymentPort,
  purchase: OpenPurchase,
  wasDeclined: boolean,
  now: () => Date,
): Promise<SettledInvoice> => {
  const isRemoved = await removeInvoice(payment, purchase);
  const { reading, state } = await readInvoice(payment, purchase);

  if (reading === "DECLINED" && ((wasDeclined && isRemoved) || isPastItsLife(purchase, now()))) {
    return { fate: "DEAD", state };
  }

  if (reading === "DECLINED" || reading === "PAYABLE") {
    return { fate: "NOT_CLOSED", state };
  }

  return { fate: reading, state };
};

export const settleInvoice = async (
  payment: PaymentPort,
  purchase: OpenPurchase,
  isSameRequest: boolean,
  now: () => Date,
): Promise<SettledInvoice> => {
  const { reading, state } = await readInvoice(payment, purchase);
  const isDeclined = reading === "DECLINED";
  const canHandBack = isSameRequest && hasTimeToPay(purchase, now());

  if (isDeclined || (reading === "PAYABLE" && !canHandBack)) {
    return retireInvoice(payment, purchase, isDeclined, now);
  }

  return { fate: reading, state };
};
