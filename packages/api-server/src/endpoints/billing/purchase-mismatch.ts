import { type Purchase } from "@prisma/client";

import { InternalServerError } from "@repo/errors";

import { prisma } from "../../db/client";
import type { PurchaseState } from "../../infrastructure/payment";
import { CURRENCY_MAP } from "../../mappers/common";
import { withMappedErrors } from "../../utils";

import { reportBillingProblem } from "./billing-report";

export const MISMATCH = "MISMATCH";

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
    reportBillingProblem(
      "billing.webhook.mismatch",
      { purchaseId: purchase.id, providerRef, field },
      new InternalServerError("An invoice does not match its purchase"),
    );
  }

  return "INVOICE_MISMATCH";
};
