import { type Purchase } from "@prisma/client";

import { BadGatewayError, PaymentProcessingError } from "@repo/errors";

import { reportBillingProblem } from "./billing-report";
import { endConfirmation } from "./confirmation-page";
import { isOutage, type SettlementDeps } from "./payment-confirmation";
import { applyInvoiceState } from "./payment-settlement";
import { closeOpenPurchase } from "./purchase-claim";
import { type OpenPurchase } from "./purchase-in-the-way";
import { type SettledInvoice, settleInvoice } from "./purchase-invoice";

type PagesInTheWay = { same: OpenPurchase | null; different: OpenPurchase[] };

type PageProblem = { purchaseId: string; error: unknown };

type PageOutcome =
  | { kind: "PAYABLE" | "SETTLED" }
  | { kind: "PROBLEM"; error: unknown; isLastRead: boolean };

const applyMovedMoney = async (
  deps: SettlementDeps,
  { id }: OpenPurchase,
  { state }: SettledInvoice,
): Promise<void> => {
  const outcome = await applyInvoiceState(deps, id, state);

  if (outcome === "APPLIED" || outcome === "INVOICE_MISMATCH") {
    throw new PaymentProcessingError();
  }
};

const applyFate = async (
  deps: SettlementDeps,
  page: OpenPurchase,
  invoice: SettledInvoice,
): Promise<"PAYABLE" | "SETTLED"> => {
  const { fate, state } = invoice;

  switch (fate) {
    case "PAYABLE":
      return fate;
    case "DEAD":
      if (state.status === "REFUNDED") {
        await applyMovedMoney(deps, page, invoice);
      } else {
        await closeOpenPurchase(page.id, page.providerRef);
      }

      return "SETTLED";
    case "PAID":
      await applyMovedMoney(deps, page, invoice);

      return "SETTLED";
    case "BEING_PAID":
      throw new PaymentProcessingError();
    case "NOT_CLOSED":
      throw new BadGatewayError("monobank did not close the earlier invoice", { id: page.id });
  }
};

const settlePage = async (
  deps: SettlementDeps,
  page: OpenPurchase,
  isSameRequest: boolean,
): Promise<PageOutcome> => {
  let invoice: SettledInvoice;

  try {
    invoice = await settleInvoice(deps.payment, page, isSameRequest, deps.now);
  } catch (error) {
    return { kind: "PROBLEM", error, isLastRead: isOutage(error) };
  }

  try {
    return { kind: await applyFate(deps, page, invoice) };
  } catch (error) {
    return { kind: "PROBLEM", error, isLastRead: false };
  }
};

export const settlePages = async (
  deps: SettlementDeps,
  { same, different }: PagesInTheWay,
): Promise<{ isSamePayable: boolean; problems: PageProblem[] }> => {
  const problems: PageProblem[] = [];
  let isSamePayable = false;

  for (const page of same === null ? different : [...different, same]) {
    const outcome = await settlePage(deps, page, page === same);

    if (outcome.kind !== "PROBLEM") {
      isSamePayable ||= outcome.kind === "PAYABLE";
      continue;
    }

    const { error, isLastRead } = outcome;
    const purchaseId = page.id;

    problems.push({ purchaseId, error });

    if (!(error instanceof PaymentProcessingError)) {
      reportBillingProblem("billing.recovery.failed", { purchaseId }, error);
    }

    if (isLastRead) {
      break;
    }
  }

  return { isSamePayable, problems };
};

const settleConfirmations = async (deps: SettlementDeps, pages: Purchase[]): Promise<void> => {
  for (const page of pages) {
    const end = await endConfirmation(deps, page);

    if ("error" in end) {
      reportBillingProblem("billing.recovery.failed", { purchaseId: page.id }, end.error);

      throw end.error;
    }

    if (end.kind !== "OVER") {
      throw new PaymentProcessingError();
    }
  }
};

export const settlePurchasesInTheWay = async (
  deps: SettlementDeps,
  { confirmations, ...pages }: PagesInTheWay & { confirmations: Purchase[] },
): Promise<{ isSamePayable: boolean }> => {
  await settleConfirmations(deps, confirmations);

  const { isSamePayable, problems } = await settlePages(deps, pages);
  const [firstProblem] = problems;

  if (firstProblem !== undefined) {
    throw firstProblem.error;
  }

  return { isSamePayable };
};
