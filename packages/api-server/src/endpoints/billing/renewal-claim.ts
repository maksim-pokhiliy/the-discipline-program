import { type Prisma, type Purchase, type Subscription } from "@prisma/client";

import { InternalServerError } from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import { TX_BUDGET_DEFAULT } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import { withMappedErrors } from "../../utils";
import { MS_PER_DAY } from "../../utils/date-helpers";

import { reportBillingProblem } from "./billing-report";
import { moveEnrollmentsToLaterCover } from "./enrollment-cover";
import { oweNoPassword, oweProgramClosed } from "./owed-email-events";
import { hasNoPassword } from "./password-link";
import {
  type ClaimedPurchase,
  insertClaim,
  lockAthletePurchases,
  START_LOCK_WAIT_MS,
} from "./purchase-claim";
import { readPurchasesInTheWay } from "./purchase-in-the-way";
import {
  findDoubtfulCharges,
  findPurchaseWithCard,
  findSoldTerms,
  readRenewed,
  type RenewedPurchase,
} from "./renewal-reads";
import {
  CHARGE_LIFE_MS,
  CLAIMED_CHARGE,
  isChargeDue,
  isClosedForGood,
  isConfirmationOver,
} from "./renewal-rules";
import { lockSubscription, settleSubscription, toSubscriptionState } from "./subscription-now";
import { type SubscriptionState } from "./subscription-state-machine.types";

const CHARGE_OF_RUN = { kind: "RENEWAL", autoRenew: true, startedBy: "RUN" } as const;

export const NEXT_CHARGE_MS = MS_PER_DAY;
export const SOON_MS = 30 * 60_000;

export type NotCharged =
  | "NOT_DUE"
  | "CLOSED_FOR_GOOD"
  | "ATHLETE_DELETED"
  | "IN_THE_WAY"
  | "HELD"
  | "NO_PASSWORD";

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

const stopRenewal = async (
  tx: TxClient,
  subscription: Subscription,
  now: Date,
): Promise<SubscriptionState> => {
  const stopped = settleSubscription(
    { ...toSubscriptionState(subscription), autoRenew: false },
    now,
  );

  await tx.subscription.update({
    where: { id: subscription.id },
    data: { ...stopped, cardToken: null, nextChargeAt: null },
  });
  await moveEnrollmentsToLaterCover(tx, subscription, now);

  return stopped;
};

export const stopClosedProgram = async (
  tx: TxClient,
  subscription: Subscription,
  now: Date,
): Promise<void> => {
  const stopped = await stopRenewal(tx, subscription, now);

  await oweProgramClosed(tx, subscription, stopped, now);
};

const stopWithoutPassword = async (
  tx: TxClient,
  subscription: Subscription,
  now: Date,
): Promise<void> => {
  const stopped = await stopRenewal(tx, subscription, now);

  await oweNoPassword(tx, subscription, stopped, now);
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

const waitForDoubt = async (
  tx: TxClient,
  subscription: Subscription,
  now: Date,
): Promise<ClaimResult | null> => {
  const doubtful = await findDoubtfulCharges(tx, subscription);

  if (doubtful.length === 0) {
    return null;
  }

  const doubtOfRun = doubtful.find(({ startedBy }) => startedBy !== "ATHLETE");

  if (doubtOfRun === undefined) {
    return notCharged("HELD");
  }

  const { id: subscriptionId } = subscription;

  await putOff(tx, { id: subscriptionId }, now, NEXT_CHARGE_MS);

  return notCharged("HELD", {
    subscriptionId,
    cause: "UNCONFIRMED_CHARGE",
    purchaseId: doubtOfRun.id,
  });
};

const claimCharge = async (
  tx: TxClient,
  subscription: Subscription,
  productTitle: string,
  now: Date,
): Promise<ClaimResult> => {
  const { id: subscriptionId, userId, productId, cardToken } = subscription;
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
    await stopClosedProgram(tx, subscription, now);

    return notCharged("CLOSED_FOR_GOOD");
  }

  const inTheWay = await readPurchasesInTheWay(tx, userId, productId, plans, now);

  const waiting =
    (await yieldTo(tx, subscription, inTheWay, now)) ?? (await waitForDoubt(tx, subscription, now));

  if (waiting !== null) {
    return waiting;
  }

  if (await hasNoPassword(tx, userId)) {
    await stopWithoutPassword(tx, subscription, now);

    return notCharged("NO_PASSWORD");
  }

  return claimCharge(tx, subscription, product.title, now);
};

export const claimRenewal = async (input: ClaimInput): Promise<RenewalClaim> => {
  const { claim, hold } = await withMappedErrors(
    prisma.$transaction((tx) => claimInTx(tx, input), TX_BUDGET_DEFAULT),
    "Renewal",
  );

  const { userId, productId } = input;

  if (claim.kind === "not-charged" && claim.reason === "CLOSED_FOR_GOOD") {
    logger.info("billing.renewal.program_closed", { userId, productId });
  }

  if (claim.kind === "not-charged" && claim.reason === "NO_PASSWORD") {
    logger.info("billing.renewal.no_password", { userId, productId });
  }

  if (hold !== null) {
    reportBillingProblem(
      "billing.renewal.held",
      { ...hold, userId, productId },
      new InternalServerError("A renewal waits for a person"),
    );
  }

  return claim;
};
