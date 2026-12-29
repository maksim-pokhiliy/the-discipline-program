import { type Purchase } from "@prisma/client";

import { logger } from "@repo/shared";

import { prisma } from "../../db/client";

import { failureCodeOf, reportBillingProblem } from "./billing-report";
import {
  callAndSettle,
  obstacleOf,
  readEnd,
  type RenewalObstacle,
  type SettleChallenge,
  settleInvoiceOf,
} from "./charge-call";
import { endConfirmation } from "./confirmation-page";
import { type SettlementDeps } from "./payment-settlement";
import { removeInvoice } from "./purchase-invoice";
import {
  claimRenewal,
  NEXT_CHARGE_MS,
  type NotCharged,
  putOff,
  type RenewalClaim,
} from "./renewal-claim";
import { declineChallengedCharge, declineWithoutCard } from "./renewal-decline";
import { chargeDueWhere } from "./renewal-rules";

export type RenewalOutcome =
  | { kind: "PAID" | "DECLINED" | "NOT_TAKEN" | "UNANSWERED" }
  | { kind: "NOT_CHARGED"; reason: NotCharged | "NO_ANSWER_ABOUT_CARD" };

export type RenewalAttempt = { outcome: RenewalOutcome; obstacle: RenewalObstacle | null };

type SubscriptionToRenew = { userId: string; productId: string };

type ClaimedCharge = Extract<RenewalClaim, { kind: "claimed" }>;
type CardlessClaim = Extract<RenewalClaim, { kind: "card-missing" }>;

const notCharged = (
  reason: NotCharged | "NO_ANSWER_ABOUT_CARD",
  obstacle: RenewalObstacle | null = null,
): RenewalAttempt => ({ outcome: { kind: "NOT_CHARGED", reason }, obstacle });

const declineChallenge =
  ({ payment, now }: SettlementDeps): SettleChallenge =>
  async (purchase, { providerRef }) => {
    if (await declineChallengedCharge(purchase, now)) {
      await removeInvoice(payment, { id: purchase.id, providerRef });
    }
  };

const charge = async (deps: SettlementDeps, claim: ClaimedCharge): Promise<RenewalAttempt> => {
  const obstacle = await callAndSettle(deps, claim, declineChallenge(deps));

  return { outcome: { kind: await readEnd(claim.purchase.id) }, obstacle };
};

const decline = async (
  { now }: SettlementDeps,
  subscription: SubscriptionToRenew,
): Promise<RenewalAttempt> =>
  (await declineWithoutCard(subscription, now))
    ? { outcome: { kind: "DECLINED" }, obstacle: null }
    : notCharged("NOT_DUE");

const waitForReadableCard = async (
  { now }: SettlementDeps,
  { userId, productId }: SubscriptionToRenew,
  purchaseId: string,
  error: unknown,
): Promise<RenewalAttempt> => {
  const readAt = now();
  const stillDue = { userId, productId, cardToken: null, ...chargeDueWhere(readAt) };

  if (await putOff(prisma, stillDue, readAt, NEXT_CHARGE_MS)) {
    reportBillingProblem(
      "billing.renewal.card_unreadable",
      { purchaseId, userId, productId },
      error,
    );
  }

  return notCharged("NO_ANSWER_ABOUT_CARD");
};

const lookForCard = async (
  deps: SettlementDeps,
  subscription: SubscriptionToRenew,
  { lastPurchase }: CardlessClaim,
): Promise<RenewalAttempt> => {
  if (lastPurchase === null) {
    return decline(deps, subscription);
  }

  const { purchaseId, providerRef } = lastPurchase;
  const unanswered = await settleInvoiceOf(deps, purchaseId, providerRef);
  const obstacle = obstacleOf(unanswered);

  if (obstacle !== null) {
    return notCharged("NO_ANSWER_ABOUT_CARD", obstacle);
  }

  if (unanswered?.kind === "UNREADABLE") {
    return waitForReadableCard(deps, subscription, purchaseId, unanswered.error);
  }

  const claim = await claimRenewal({ ...subscription, now: deps.now() });

  switch (claim.kind) {
    case "claimed":
      return charge(deps, claim);
    case "card-missing":
      return decline(deps, subscription);
    case "page-over":
      return notCharged("IN_THE_WAY");
    case "not-charged":
      return notCharged(claim.reason);
  }
};

const settleClaim = async (
  deps: SettlementDeps,
  subscription: SubscriptionToRenew,
  claim: RenewalClaim,
): Promise<RenewalAttempt> => {
  switch (claim.kind) {
    case "claimed":
      return charge(deps, claim);
    case "card-missing":
      return lookForCard(deps, subscription, claim);
    case "page-over":
      return notCharged("IN_THE_WAY");
    case "not-charged":
      return notCharged(claim.reason);
  }
};

const renewAfterPage = async (
  deps: SettlementDeps,
  subscription: SubscriptionToRenew,
  page: Purchase,
): Promise<RenewalAttempt> => {
  const end = await endConfirmation(deps, page);

  switch (end.kind) {
    case "OVER":
      return settleClaim(
        deps,
        subscription,
        await claimRenewal({ ...subscription, now: deps.now() }),
      );
    case "PAID":
      return notCharged("NOT_DUE");
    case "WAITING":
      return notCharged("IN_THE_WAY");
    case "FAILED":
      throw end.error;
    case "OUTAGE":
    case "REFUSED":
    case "REJECTED":
    case "UNREADABLE":
      logger.warn("billing.renewal.invoice_unread", {
        purchaseId: page.id,
        code: failureCodeOf(end.error),
      });

      return notCharged("IN_THE_WAY", obstacleOf(end));
  }
};

export const attemptRenewal = async (
  deps: SettlementDeps,
  { userId, productId }: SubscriptionToRenew,
): Promise<RenewalAttempt> => {
  const subscription = { userId, productId };
  const claim = await claimRenewal({ ...subscription, now: deps.now() });

  return claim.kind === "page-over"
    ? renewAfterPage(deps, subscription, claim.page)
    : settleClaim(deps, subscription, claim);
};

export const renewSubscription = async (
  deps: SettlementDeps,
  subscription: { userId: string; productId: string },
): Promise<RenewalOutcome> => (await attemptRenewal(deps, subscription)).outcome;
