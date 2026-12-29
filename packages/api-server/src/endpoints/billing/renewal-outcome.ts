import { type Purchase, type PurchaseStage, type Subscription } from "@prisma/client";

import { InternalServerError } from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import { TX_BUDGET_LONG } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import { findOrThrow, withMappedErrors } from "../../utils";
import { MS_PER_DAY } from "../../utils/date-helpers";

import { type BankRejection, reportBillingProblem, throwServerError } from "./billing-report";
import { chargeVerdictOf } from "./charge-verdict";
import { moveEnrollmentsToLaterCover } from "./enrollment-cover";
import { lockAthletePurchases, movePurchaseIn, PAYMENT_LOCK_WAIT_MS } from "./purchase-claim";
import { putOff, SOON_MS } from "./renewal-claim";
import { NO_ANSWER, NOT_FOUND } from "./renewal-invoice";
import { isChargeDue } from "./renewal-rules";
import { lockSubscription, toSubscriptionState } from "./subscription-now";
import { applySubscriptionEvent } from "./subscription-state-machine";

const REPEAT_AFTER_MS = MS_PER_DAY;

const NO_CODE = "NO_CODE";
const CARD_MISSING = "CARD_MISSING";
const CHALLENGE = "CHALLENGE";

const DECLINED_WITHOUT_A_BANK_CODE: ReadonlySet<string> = new Set([NO_CODE, CHALLENGE]);

type ChargeRecord = Pick<Purchase, "id" | "userId" | "productId">;

type ChargedSubscription = Pick<Purchase, "userId" | "productId">;

type AskedCharge = Pick<Purchase, "id" | "userId" | "providerRef">;

type ChargeMove = {
  stage: "CLOSED" | "UNCONFIRMED";
  failureCode: string;
  providerRef?: string | null;
};

type MovedCharge = { createdAt: Date; wasTold: boolean };

export type FaultCode = "HTTP_401" | "HTTP_403" | "CARD_UNREADABLE" | "REQUEST_INVALID";

export type ChargeEnd = "PAID" | "DECLINED" | "NOT_TAKEN" | "UNANSWERED";

export const isChargeAwaited = (stage: PurchaseStage): boolean =>
  stage === "CLAIMED" || stage === "UNCONFIRMED";

export const chargeEndOf = ({
  stage,
  deliveredAt,
  failureCode,
}: Pick<Purchase, "stage" | "deliveredAt" | "failureCode">): ChargeEnd => {
  if (stage === "PAID" || deliveredAt !== null) {
    return "PAID";
  }

  if (stage !== "CLOSED") {
    return "UNANSWERED";
  }

  const isDeclined =
    failureCode === null ||
    DECLINED_WITHOUT_A_BANK_CODE.has(failureCode) ||
    chargeVerdictOf(failureCode) === "DECLINED";

  return isDeclined ? "DECLINED" : "NOT_TAKEN";
};

const writeUnderLock = async <Written>(
  userId: string,
  write: (tx: TxClient) => Promise<Written>,
): Promise<Written> => {
  try {
    return await prisma.$transaction(async (tx) => {
      await lockAthletePurchases(tx, userId, PAYMENT_LOCK_WAIT_MS);

      return write(tx);
    }, TX_BUDGET_LONG);
  } catch (error) {
    return throwServerError(error, "Renewal");
  }
};

const moveCharge = async (
  tx: TxClient,
  id: string,
  { stage, failureCode, ...held }: ChargeMove,
): Promise<MovedCharge | null> => {
  const { createdAt, failureCode: toldCode } = await findOrThrow(
    tx.purchase.findUnique({ where: { id }, select: { createdAt: true, failureCode: true } }),
    "Purchase",
  );
  const isMoved =
    (await movePurchaseIn(tx, id, { from: "CLAIMED", ...held, to: { stage, failureCode } })) ||
    (stage === "CLOSED" &&
      (await movePurchaseIn(tx, id, {
        from: "UNCONFIRMED",
        ...held,
        to: { stage, failureCode },
      })));

  return isMoved ? { createdAt, wasTold: toldCode !== null } : null;
};

const openGrace = async (
  tx: TxClient,
  subscription: Subscription,
  declinedAt: Date,
): Promise<boolean> => {
  const transition = applySubscriptionEvent(toSubscriptionState(subscription), {
    kind: "renewal-declined",
    declinedAt,
  });

  if (transition.kind === "refused") {
    return false;
  }

  await tx.subscription.update({
    where: { id: subscription.id },
    data: {
      ...transition.next,
      nextChargeAt: new Date(declinedAt.getTime() + REPEAT_AFTER_MS),
    },
  });
  await moveEnrollmentsToLaterCover(tx, subscription, declinedAt);

  return true;
};

const declineCharge = async (
  { id: purchaseId, userId, productId }: ChargeRecord,
  failureCode: string,
  now: () => Date,
): Promise<boolean> => {
  const isMoved = await writeUnderLock(userId, async (tx) => {
    const declinedAt = now();
    const subscription = await lockSubscription(tx, userId, productId);
    const charge = await moveCharge(tx, purchaseId, { stage: "CLOSED", failureCode });
    const isPeriodStillOwed =
      charge !== null && subscription !== null && charge.createdAt >= subscription.currentPeriodEnd;

    if (isPeriodStillOwed) {
      await openGrace(tx, subscription, declinedAt);
    }

    return charge !== null;
  });

  if (isMoved) {
    logger.info("billing.renewal.declined", { purchaseId, productId, failureCode });
  }

  return isMoved;
};

export const declineChallengedCharge = (charge: ChargeRecord, now: () => Date): Promise<boolean> =>
  declineCharge(charge, CHALLENGE, now);

export const declineWithoutCard = async (
  { userId, productId }: ChargedSubscription,
  now: () => Date,
): Promise<boolean> => {
  const declinedId = await writeUnderLock(userId, async (tx) => {
    const declinedAt = now();
    const subscription = await lockSubscription(tx, userId, productId);

    if (subscription?.cardToken !== null || !isChargeDue(subscription, declinedAt)) {
      return null;
    }

    const { id, status } = subscription;

    if (status === "PAST_DUE") {
      await putOff(tx, { id }, declinedAt, REPEAT_AFTER_MS);

      return id;
    }

    return (await openGrace(tx, subscription, declinedAt)) ? id : null;
  });

  if (declinedId !== null) {
    logger.warn("billing.renewal.declined", {
      subscriptionId: declinedId,
      productId,
      failureCode: CARD_MISSING,
    });
  }

  return declinedId !== null;
};

const closeNotByCard = async (
  { id: purchaseId, userId }: ChargeRecord,
  failureCode: string,
  writeRow?: (tx: TxClient) => Promise<unknown>,
): Promise<boolean> => {
  const isMoved = await writeUnderLock(userId, async (tx) => {
    const charge = await moveCharge(tx, purchaseId, { stage: "CLOSED", failureCode });

    if (charge !== null) {
      await writeRow?.(tx);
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
  closeNotByCard(charge, code, (tx) => {
    const { userId, productId } = charge;
    const closedAt = now();

    return putOff(
      tx,
      { userId, productId, status: "PAST_DUE", autoRenew: true, graceEndsAt: { gt: closedAt } },
      closedAt,
      SOON_MS,
    );
  });

export const settleFailedCharge = (
  charge: ChargeRecord,
  failureCode: string | null,
  now: () => Date,
): Promise<boolean> =>
  failureCode === null || chargeVerdictOf(failureCode) === "DECLINED"
    ? declineCharge(charge, failureCode ?? NO_CODE, now)
    : closeNotByCard(charge, failureCode);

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
