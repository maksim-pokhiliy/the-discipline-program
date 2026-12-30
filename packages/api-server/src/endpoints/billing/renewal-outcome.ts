import { type Purchase, type PurchaseStage } from "@prisma/client";

import { InternalServerError } from "@repo/errors";

import { prisma } from "../../db/client";
import { type TxClient } from "../../db/tx";
import { withMappedErrors } from "../../utils";

import { type BankRejection, reportBillingProblem } from "./billing-report";
import { CHALLENGE, CHALLENGE_OVER, chargeVerdictOf, NO_CODE } from "./charge-verdict";
import { putOff, SOON_MS } from "./renewal-claim";
import { declineCharge, isChargeOfGrace } from "./renewal-decline";
import { NO_ANSWER, NOT_FOUND } from "./renewal-invoice";
import { type ChargeMove, type ChargeRecord, moveCharge, writeUnderLock } from "./renewal-move";
import { isInGrace } from "./renewal-rules";
import { lockSubscription } from "./subscription-now";

type AskedCharge = Pick<Purchase, "id" | "userId" | "providerRef">;

export type FaultCode = "HTTP_401" | "HTTP_403" | "CARD_UNREADABLE" | "REQUEST_INVALID";

export const isChargeAwaited = (stage: PurchaseStage): boolean =>
  stage === "CLAIMED" || stage === "UNCONFIRMED";

const closeNotByCard = async (
  { id: purchaseId, userId }: ChargeRecord,
  failureCode: string,
  writeRowOfRun?: (tx: TxClient, closed: Pick<Purchase, "createdAt">) => Promise<unknown>,
): Promise<boolean> => {
  const isMoved = await writeUnderLock(userId, async (tx) => {
    const charge = await moveCharge(tx, purchaseId, { stage: "CLOSED", failureCode });

    if (charge !== null && charge.startedBy !== "ATHLETE") {
      await writeRowOfRun?.(tx, charge);
    }

    return charge !== null;
  });

  if (isMoved) {
    reportBillingProblem(
      "billing.renewal.not_by_card",
      { purchaseId, failureCode },
      new InternalServerError("A charge was not taken for another reason than the card"),
    );
  }

  return isMoved;
};

export const closeExpiredCharge = (charge: ChargeRecord): Promise<boolean> =>
  closeNotByCard(charge, "EXPIRED");

export const closeUntakenCharge = (
  charge: ChargeRecord,
  code: FaultCode,
  now: () => Date,
): Promise<boolean> =>
  closeNotByCard(charge, code, async (tx, closed) => {
    const closedAt = now();
    const subscription = await lockSubscription(tx, charge.userId, charge.productId);
    const isRepeatUnused =
      subscription?.autoRenew === true &&
      isInGrace(subscription, closedAt) &&
      isChargeOfGrace(subscription, closed);

    if (isRepeatUnused) {
      await putOff(tx, { id: subscription.id }, closedAt, SOON_MS);
    }
  });

export const settleFailedCharge = (
  charge: ChargeRecord,
  failureCode: string | null,
  now: () => Date,
): Promise<boolean> =>
  failureCode === null || chargeVerdictOf(failureCode) === "DECLINED"
    ? declineCharge(charge, failureCode ?? NO_CODE, now)
    : closeNotByCard(charge, failureCode);

export const closeLatePage = async ({ id }: Pick<ChargeRecord, "id">): Promise<void> => {
  await withMappedErrors(
    prisma.purchase.updateMany({
      where: { id, stage: "CLOSED", failureCode: CHALLENGE },
      data: { failureCode: CHALLENGE_OVER },
    }),
    "Purchase",
  );
};

const giveUpOnAnswer = async (
  { id: purchaseId, userId, providerRef }: AskedCharge,
  move: ChargeMove,
): Promise<boolean> => {
  const charge = await writeUnderLock(userId, (tx) =>
    moveCharge(tx, purchaseId, { ...move, providerRef }),
  );

  if (charge !== null && !charge.wasTold) {
    reportBillingProblem(
      "billing.renewal.unanswered",
      { purchaseId, failureCode: move.failureCode },
      new InternalServerError("A charge got no answer for a day"),
    );
  }

  return charge !== null;
};

export const closeUnfoundCharge = (charge: AskedCharge): Promise<boolean> =>
  giveUpOnAnswer(charge, { stage: "CLOSED", failureCode: NOT_FOUND });

export const leaveChargeToPerson = (charge: AskedCharge): Promise<boolean> =>
  giveUpOnAnswer(charge, { stage: "UNCONFIRMED", failureCode: NO_ANSWER });

export const noteRefusedCharge = async (
  { id: purchaseId }: ChargeRecord,
  { status, bankCode }: BankRejection,
): Promise<boolean> => {
  const failureCode = bankCode === null ? `HTTP_${status}` : `HTTP_${status}:${bankCode}`;
  const { count } = await withMappedErrors(
    prisma.purchase.updateMany({
      where: { id: purchaseId, stage: "CLAIMED", failureCode: null },
      data: { failureCode },
    }),
    "Purchase",
  );

  if (count === 1) {
    reportBillingProblem(
      "billing.renewal.refused",
      { purchaseId, failureCode },
      new InternalServerError("monobank refused a charge in a way we do not know"),
    );
  }

  return count === 1;
};
