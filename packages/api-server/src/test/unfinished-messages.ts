import { TimeoutError } from "@repo/errors";

import type { PurchaseState } from "../infrastructure/payment/port";

import { outcomeOf } from "./concurrency";
import type { LedgerInvoice } from "./fake-payment";
import type { PurchaseStand } from "./purchase-stand";

export const loseMessage = async (
  { payment, webhook }: PurchaseStand,
  invoice: LedgerInvoice,
  told?: Partial<PurchaseState>,
): Promise<void> => {
  const { beforeFetch } = payment.hooks;

  payment.hooks.beforeFetch = async () => {
    throw new TimeoutError("monobank did not answer in time");
  };

  try {
    const outcome = await outcomeOf(webhook.receive(payment.tell(invoice, { told })));

    if (outcome.kind !== "refused" || outcome.code !== "TIMEOUT") {
      throw new Error("the message was not left unfinished by a lost status read");
    }
  } finally {
    payment.hooks.beforeFetch = beforeFetch;
  }
};
