import { type Subscription } from "@prisma/client";

import { type TxClient } from "../../db/tx";

import { chargeEndOf } from "./charge-verdict";

export const MAX_OWN_ATTEMPTS = 5;

export type OwnRetryRefusal =
  | "NOT_IN_GRACE"
  | "NO_CARD"
  | "CLOSED_FOR_GOOD"
  | "NO_SOLD_TERMS"
  | "NO_ATTEMPTS_LEFT";

export const countDeclinedAttempts = async (
  client: Pick<TxClient, "purchase">,
  { userId, productId, currentPeriodEnd }: Subscription,
): Promise<number> => {
  const attempts = await client.purchase.findMany({
    where: {
      userId,
      productId,
      kind: "RENEWAL",
      startedBy: "ATHLETE",
      createdAt: { gte: currentPeriodEnd },
    },
    select: { stage: true, deliveredAt: true, failureCode: true },
  });

  return attempts.filter((attempt) => chargeEndOf(attempt) === "DECLINED").length;
};
