import { type Purchase } from "@prisma/client";

import { InternalServerError } from "@repo/errors";
import { logger } from "@repo/shared";

import { isWaitingForAthlete, readEnd } from "./charge-call";
import { type ChargeEnd, chargeVerdictOf } from "./charge-verdict";
import { readStatus, type SettlementDeps, type StatusReading } from "./payment-settlement";
import { removeInvoice } from "./purchase-invoice";
import { askMonobank, findWork, settleAnswer, type WorkResult } from "./purchase-work";
import { declineChallengedCharge } from "./renewal-decline";
import { isConfirmationOver } from "./renewal-rules";
import { readUnfinishedMessages } from "./webhook-ledger";

type PageEnd = "PAID" | "OVER" | "WAITING";

export type ConfirmationEnd = { kind: PageEnd } | Extract<WorkResult, { error: unknown }>;

const PAGE_END_OF: Record<ChargeEnd, PageEnd> = {
  PAID: "PAID",
  DECLINED: "OVER",
  NOT_TAKEN: "OVER",
  UNANSWERED: "WAITING",
};

const asUnconfirmed = ({ state, readAt }: StatusReading): StatusReading =>
  state.status === "FAILED" && chargeVerdictOf(state.failureCode) === "DECLINED"
    ? { state: { ...state, status: "EXPIRED" }, readAt }
    : { state, readAt };

export const endConfirmation = async (
  deps: SettlementDeps,
  page: Purchase,
): Promise<ConfirmationEnd> => {
  const { id: purchaseId, userId } = page;
  const work = await findWork(page, await readUnfinishedMessages(userId));

  if (work?.kind !== "settle") {
    throw new InternalServerError("A confirmation page has no invoice", { purchaseId });
  }

  const { providerRef } = work.target;

  await removeInvoice(deps.payment, { id: purchaseId, providerRef });

  const read = await askMonobank(() => readStatus(deps, providerRef));

  if (read.kind !== "ANSWERED") {
    return read;
  }

  const settled = await settleAnswer(deps, work, asUnconfirmed(read.answer));

  if (settled.kind !== "SETTLED") {
    return settled;
  }

  const isStillWaiting =
    settled.outcome === "NOTHING_DUE" && isWaitingForAthlete(read.answer.state.status);

  if (isStillWaiting && isConfirmationOver(page, deps.now())) {
    await declineChallengedCharge(page, deps.now);
  }

  const kind = PAGE_END_OF[await readEnd(purchaseId)];

  if (kind === "OVER") {
    logger.info("billing.renewal.confirmation_over", { purchaseId });
  }

  return { kind };
};
