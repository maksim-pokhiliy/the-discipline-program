import { type Prisma, type Purchase, type Subscription } from "@prisma/client";

import { InternalServerError } from "@repo/errors";

import { prisma } from "../../db/client";
import { TX_BUDGET_DEFAULT } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import { withMappedErrors } from "../../utils";
import { MS_PER_DAY } from "../../utils/date-helpers";

import { reportBillingProblem } from "./billing-report";
import { moveEnrollmentsToLaterCover } from "./enrollment-cover";
import {
  type ClaimedPurchase,
  insertClaim,
  lockAthletePurchases,
  START_LOCK_WAIT_MS,
} from "./purchase-claim";
import { readPurchasesInTheWay } from "./purchase-in-the-way";
import {
  findDoubtfulCharge,
  findPurchaseWithCard,
  findSoldTerms,
  readRenewed,
  type RenewedPurchase,
} from "./renewal-reads";
import { CLAIMED_CHARGE, isChargeDue, isClosedForGood, isConfirmationOver } from "./renewal-rules";
import { lockSubscription, settleSubscription, toSubscriptionState } from "./subscription-now";

const CHARGE_LIFE_MS = MS_PER_DAY;
const CHARGE_OF_RUN = { kind: "RENEWAL", autoRenew: true, startedBy: "RUN" } as const;

export const NEXT_CHARGE_MS = MS_PER_DAY;
export const SOON_MS = 30 * 60_000;

export type NotCharged = "NOT_DUE" | "CLOSED_FOR_GOOD" | "ATHLETE_DELETED" | "IN_THE_WAY" | "HELD";

export type RenewalClaim =
  | { kind: "claimed"; purchase: ClaimedPurchase; encryptedCard: string }
  | { kind: "card-missing"; lastPurchase: RenewedPurchase | null }
  | { kind: "page-over"; page: Purchase }
  | { kind: "not-charged"; reason: NotCharged };

type ClaimInput = { userId: string; productId: string; now: Date };

type Hold = { subscriptionId: string } & (
  | { cause: "UNCONFIRMED_CHARGE"; purchaseId: string }
  | { cause: "NO_SOLD_TERMS" }
);

type ClaimResult = { claim: RenewalClaim; hold: Hold | null };

const notCharged = (reason: NotCharged, hold: Hold | null = null): ClaimResult => ({
  claim: { kind: "not-charged", reason },
  hold,
});

export const putOff = async (
  client: Pick<TxClient, "subscription">,
  where: Prisma.SubscriptionWhereInput,
  now: Date,
  pauseMs: number,
): Promise<boolean> => {
  const { count } = await withMappedErrors(
    client.subscription.updateMany({
      where,
      data: { nextChargeAt: new Date(now.getTime() + pauseMs) },
    }),
    "Subscription",
  );

  return count === 1;
};

const stopRenewal = async (tx: TxClient, subscription: Subscription, now: Date): Promise<void> => {
  const stopped = { ...toSubscriptionState(subscription), autoRenew: false };

  await tx.subscription.update({
    where: { id: subscription.id },
    data: { ...settleSubscription(stopped, now), cardToken: null, nextChargeAt: null },
  });
  await moveEnrollmentsToLaterCover(tx, subscription, now);
};

const yieldTo = async (
  tx: TxClient,
  { id }: Subscription,
  inTheWay: Purchase[],
  now: Date,
): Promise<ClaimResult | null> => {
  const holding = inTheWay.filter((purchase) => !isConfirmationOver(purchase, now));

  if (holding.length > 0) {
    if (holding.some(({ startedBy }) => startedBy !== "ATHLETE")) {
      await putOff(tx, { id }, now, SOON_MS);
    }

    return notCharged("IN_THE_WAY");
  }

  const [page] = inTheWay;

  return page === undefined ? null : { claim: { kind: "page-over", page }, hold: null };
};

const claimCharge = async (
  tx: TxClient,
  subscription: Subscription,
  productTitle: string,
  now: Date,
): Promise<ClaimResult> => {
  const { id: subscriptionId, userId, productId, cardToken } = subscription;
  const doubtful = await findDoubtfulCharge(tx, subscription);

  if (doubtful !== null) {
    await putOff(tx, { id: subscriptionId }, now, NEXT_CHARGE_MS);

    const { id: purchaseId } = doubtful;

    return notCharged("HELD", { subscriptionId, cause: "UNCONFIRMED_CHARGE", purchaseId });
  }

  const sold = await findSoldTerms(tx, subscription);

  if (sold === null) {
    await putOff(tx, { id: subscriptionId }, now, NEXT_CHARGE_MS);

    return notCharged("HELD", { subscriptionId, cause: "NO_SOLD_TERMS" });
  }

  if (cardToken === null) {
    const lastPurchase = await findPurchaseWithCard(tx, subscription);

    return { claim: { kind: "card-missing", lastPurchase }, hold: null };
  }

  const terms = { ...sold, ...CHARGE_OF_RUN, productId };
  const purchase = await insertClaim(tx, userId, terms, now, CHARGE_LIFE_MS);

  await putOff(tx, { id: subscriptionId }, now, NEXT_CHARGE_MS);

  return {
    claim: {
      kind: "claimed",
      purchase: { ...purchase, productTitle },
      encryptedCard: cardToken,
    },
    hold: null,
  };
};

const claimInTx = async (
  tx: TxClient,
  { userId, productId, now }: ClaimInput,
): Promise<ClaimResult> => {
  await lockAthletePurchases(tx, userId, START_LOCK_WAIT_MS);

  const subscription = await lockSubscription(tx, userId, productId);

  if (subscription === null || !isChargeDue(subscription, now)) {
    return notCharged("NOT_DUE");
  }

  const claimed = await tx.purchase.findMany({ where: { ...CLAIMED_CHARGE, userId, productId } });
  const behindCharge = await yieldTo(tx, subscription, claimed, now);

  if (behindCharge !== null) {
    return behindCharge;
  }

  const { isAthleteDeleted, product, plans, programs } = await readRenewed(tx, subscription);

  if (isAthleteDeleted) {
    await stopRenewal(tx, subscription, now);

    return notCharged("ATHLETE_DELETED");
  }

  if (isClosedForGood(product, programs)) {
    await stopRenewal(tx, subscription, now);

    return notCharged("CLOSED_FOR_GOOD");
  }

  const inTheWay = await readPurchasesInTheWay(tx, userId, productId, plans, now);

  return (
    (await yieldTo(tx, subscription, inTheWay, now)) ??
    claimCharge(tx, subscription, product.title, now)
  );
};

export const claimRenewal = async (input: ClaimInput): Promise<RenewalClaim> => {
  const { claim, hold } = await withMappedErrors(
    prisma.$transaction((tx) => claimInTx(tx, input), TX_BUDGET_DEFAULT),
    "Renewal",
  );

  if (hold !== null) {
    const { userId, productId } = input;

    reportBillingProblem(
      "billing.renewal.held",
      { ...hold, userId, productId },
      new InternalServerError("A renewal waits for a person"),
    );
  }

  return claim;
};
