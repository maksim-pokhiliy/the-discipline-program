import { type Purchase, type Subscription } from "@prisma/client";

import { logger } from "@repo/shared";

import { type TxClient } from "../../db/tx";
import { MS_PER_DAY } from "../../utils/date-helpers";

import { CHALLENGE } from "./charge-verdict";
import { moveEnrollmentsToLaterCover } from "./enrollment-cover";
import { oweChargeFailed, oweLastDay } from "./owed-email-events";
import { firstDeclineOf } from "./paid-period";
import { putOff } from "./renewal-claim";
import { type ChargeRecord, moveCharge, writeUnderLock } from "./renewal-move";
import { isChargeDue } from "./renewal-rules";
import { lockSubscription, toSubscriptionState } from "./subscription-now";
import { applySubscriptionEvent } from "./subscription-state-machine";

const REPEAT_AFTER_MS = MS_PER_DAY;

const CARD_MISSING = "CARD_MISSING";

type ChargedSubscription = Pick<Purchase, "userId" | "productId">;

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

  const opened = await tx.subscription.update({
    where: { id: subscription.id },
    data: {
      ...transition.next,
      nextChargeAt: new Date(declinedAt.getTime() + REPEAT_AFTER_MS),
    },
  });

  await moveEnrollmentsToLaterCover(tx, subscription, declinedAt);
  await oweChargeFailed(tx, opened, declinedAt);

  return true;
};

export const isChargeOfGrace = (
  subscription: Subscription,
  { createdAt }: Pick<Purchase, "createdAt">,
): boolean => {
  const graceStart = firstDeclineOf(toSubscriptionState(subscription));

  return graceStart !== null && createdAt > graceStart;
};

export const declineCharge = async (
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

    if (isPeriodStillOwed && charge.startedBy !== "ATHLETE") {
      const isGraceOpened = await openGrace(tx, subscription, declinedAt);

      if (!isGraceOpened && isChargeOfGrace(subscription, charge)) {
        await oweLastDay(tx, subscription, declinedAt);
      }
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
      await oweLastDay(tx, subscription, declinedAt);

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
