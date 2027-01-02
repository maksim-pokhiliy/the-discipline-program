import { type Purchase, type PurchaseOrder } from "@prisma/client";

import { InternalServerError } from "@repo/errors";

import { prisma } from "../../db/client";
import type { PurchaseState } from "../../infrastructure/payment";
import { CURRENCY_MAP } from "../../mappers/common";
import { withMappedErrors } from "../../utils";

import { reportBillingProblem } from "./billing-report";

export const MISMATCH = "MISMATCH";
export const NO_END = "NO_END";

type RefusedInvoice = { providerRef: string; isPageLeftOnMismatch?: boolean };

type InvoiceField = "invoice" | "reference" | "amount" | "currency";

export const findMismatch = (
  {
    id,
    providerRef,
    amountCents,
    currency,
  }: Pick<Purchase, "id" | "providerRef" | "amountCents" | "currency">,
  state: PurchaseState,
): InvoiceField | null => {
  if (providerRef !== null && providerRef !== state.providerRef) {
    return "invoice";
  }

  if (state.reference !== id) {
    return "reference";
  }

  if (state.amountCents !== amountCents) {
    return "amount";
  }

  return state.currency === CURRENCY_MAP[currency] ? null : "currency";
};

const leaveMismatchToPerson = async ({ id }: Purchase): Promise<boolean> => {
  const { count } = await withMappedErrors(
    prisma.purchase.updateMany({
      where: {
        id,
        stage: { in: ["CLAIMED", "OPEN", "UNCONFIRMED"] },
        OR: [{ failureCode: null }, { failureCode: { not: MISMATCH } }],
      },
      data: { stage: "UNCONFIRMED", failureCode: MISMATCH },
    }),
    "Purchase",
  );

  return count === 1;
};

const reportMismatch = (ids: Record<string, string>): void =>
  reportBillingProblem(
    "billing.webhook.mismatch",
    ids,
    new InternalServerError("An invoice does not match its purchase"),
  );

export const refuseInvoice = async (
  purchase: Purchase,
  { providerRef, isPageLeftOnMismatch = false }: RefusedInvoice,
  field: InvoiceField,
): Promise<"INVOICE_MISMATCH"> => {
  const { kind, stage } = purchase;
  const isLeftToPerson =
    stage !== "PAID" &&
    stage !== "CLOSED" &&
    (kind === "RENEWAL" ? field !== "invoice" : isPageLeftOnMismatch);

  if (!isLeftToPerson || (await leaveMismatchToPerson(purchase))) {
    reportMismatch({ purchaseId: purchase.id, providerRef, field });
  }

  return "INVOICE_MISMATCH";
};

const leaveOrderToPerson = async (id: string): Promise<boolean> => {
  const { count } = await withMappedErrors(
    prisma.purchaseOrder.updateMany({
      where: {
        id,
        stage: { notIn: ["PAID", "REFUNDED"] },
        OR: [{ failureCode: null }, { failureCode: { not: MISMATCH } }],
      },
      data: { stage: "UNCONFIRMED", failureCode: MISMATCH },
    }),
    "Purchase order",
  );

  return count === 1;
};

export const refuseOrderInvoice = async (
  { id: orderId }: Pick<PurchaseOrder, "id">,
  providerRef: string,
  field: InvoiceField,
): Promise<"INVOICE_MISMATCH"> => {
  if (field === "invoice" || (await leaveOrderToPerson(orderId))) {
    reportMismatch({ orderId, providerRef, field });
  }

  return "INVOICE_MISMATCH";
};
