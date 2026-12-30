import { type Prisma, type Purchase, type Subscription } from "@prisma/client";

import { type TxClient } from "../../db/tx";

import { chargeEndOf } from "./charge-verdict";
import { type Grace, readGrace } from "./grace-terms";
import { doubtfulChargeWhere, type RenewedSubscription, type SoldTerms } from "./renewal-reads";
import { holdingChargeWhere, isClosedForGood, isConfirmationOver } from "./renewal-rules";

export const MAX_OWN_ATTEMPTS = 5;

export type OwnRetryRefusal =
  | "NOT_IN_GRACE"
  | "NO_CARD"
  | "CLOSED_FOR_GOOD"
  | "NO_SOLD_TERMS"
  | "NO_ATTEMPTS_LEFT";

type ChargedRow = Pick<
  Subscription,
  | "id"
  | "userId"
  | "productId"
  | "provider"
  | "status"
  | "autoRenew"
  | "currentPeriodEnd"
  | "graceEndsAt"
  | "cardToken"
>;

type RetryOffer =
  | { kind: "offered"; sold: SoldTerms; encryptedCard: string }
  | { kind: "refused"; reason: OwnRetryRefusal };

type WaitingPage = Pick<Purchase, "expiresAt"> & { pageUrl: string };

export type OwnRetry = {
  grace: Grace;
  offer: RetryOffer;
  retriesLeft: number;
  isBehindCharge: boolean;
  waitingPage: WaitingPage | null;
};

export const countDeclinedAttempts = async (
  client: Pick<TxClient, "purchase">,
  { userId, productId, currentPeriodEnd }: ChargedRow,
  now: Date,
): Promise<number> => {
  const attempts = await client.purchase.findMany({
    where: {
      userId,
      productId,
      kind: "RENEWAL",
      startedBy: "ATHLETE",
      createdAt: { gte: currentPeriodEnd },
    },
    select: {
      kind: true,
      stage: true,
      deliveredAt: true,
      failureCode: true,
      pageUrl: true,
      expiresAt: true,
    },
  });

  return attempts.filter(
    (attempt) => chargeEndOf(attempt) === "DECLINED" || isConfirmationOver(attempt, now),
  ).length;
};

const standingChargeWhere = (
  subscription: ChargedRow,
  plans: RenewedSubscription["plans"],
  now: Date,
): Prisma.PurchaseWhereInput => {
  const { userId, productId } = subscription;
  const planId = { in: plans.map((plan) => plan.planId) };

  return {
    OR: [
      doubtfulChargeWhere(subscription),
      {
        ...holdingChargeWhere(now),
        userId,
        OR: [{ productId }, { product: { plans: { some: { planId } } } }],
      },
    ],
  };
};

const readStandingCharges = async (
  client: Pick<TxClient, "purchase">,
  subscription: ChargedRow,
  plans: RenewedSubscription["plans"],
  now: Date,
): Promise<Pick<OwnRetry, "isBehindCharge" | "waitingPage">> => {
  const standing = await client.purchase.findMany({
    where: standingChargeWhere(subscription, plans, now),
    select: { productId: true, stage: true, pageUrl: true, expiresAt: true },
  });
  const [charge] = standing;
  const isHisPage =
    standing.length === 1 &&
    charge?.stage === "CLAIMED" &&
    charge.productId === subscription.productId;

  return isHisPage && charge.pageUrl !== null
    ? {
        isBehindCharge: false,
        waitingPage: { pageUrl: charge.pageUrl, expiresAt: charge.expiresAt },
      }
    : { isBehindCharge: standing.length > 0, waitingPage: null };
};

const offerOf = (
  { autoRenew, cardToken }: ChargedRow,
  { terms, renewed: { isAthleteDeleted, product, programs } }: Grace,
  retriesLeft: number,
): RetryOffer => {
  if (!autoRenew || isAthleteDeleted || isClosedForGood(product, programs)) {
    return { kind: "refused", reason: "CLOSED_FOR_GOOD" };
  }

  if (cardToken === null) {
    return { kind: "refused", reason: "NO_CARD" };
  }

  if (terms === null) {
    return { kind: "refused", reason: "NO_SOLD_TERMS" };
  }

  if (retriesLeft === 0) {
    return { kind: "refused", reason: "NO_ATTEMPTS_LEFT" };
  }

  const { priceId, amountCents, currency, periodCount, periodUnit } = terms;

  return {
    kind: "offered",
    sold: { priceId, amountCents, currency, periodCount, periodUnit },
    encryptedCard: cardToken,
  };
};

export const readOwnRetry = async (
  client: Pick<TxClient, "purchase" | "subscription">,
  subscription: ChargedRow,
  now: Date,
): Promise<OwnRetry | null> => {
  const grace = await readGrace(client, subscription, now);

  if (grace === null) {
    return null;
  }

  const declined = await countDeclinedAttempts(client, subscription, now);
  const retriesLeft = Math.max(0, MAX_OWN_ATTEMPTS - declined);

  return {
    grace,
    retriesLeft,
    offer: offerOf(subscription, grace, retriesLeft),
    ...(await readStandingCharges(client, subscription, grace.renewed.plans, now)),
  };
};
