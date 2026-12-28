import { BadGatewayError, InternalServerError, TimeoutError } from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import type { ChargeOutcome } from "../../infrastructure/payment";
import { findOrThrow } from "../../utils";

import { failureCodeOf, rejectionOf, reportBillingProblem } from "./billing-report";
import { decryptCardToken } from "./card-token-cipher";
import { readStatus, type SettlementDeps, settleReading } from "./payment-settlement";
import { type ClaimedPurchase } from "./purchase-claim";
import { toChargeInput } from "./purchase-invoice";
import { askMonobank, type Unanswered } from "./purchase-work";
import {
  claimRenewal,
  NEXT_CHARGE_MS,
  type NotCharged,
  putOff,
  type RenewalClaim,
  SOON_MS,
} from "./renewal-claim";
import {
  type ChargeEnd,
  chargeEndOf,
  closeUntakenCharge,
  declineChallengedCharge,
  declineWithoutCard,
  holdInvoice,
  noteRefusedCharge,
  type UntakenCode,
} from "./renewal-outcome";
import { chargeDueWhere } from "./renewal-rules";

const CODE_OF_ACCESS_REFUSAL: ReadonlyMap<number, UntakenCode> = new Map([
  [401, "HTTP_401"],
  [403, "HTTP_403"],
]);

export type RenewalOutcome =
  | { kind: "PAID" | "DECLINED" | "NOT_TAKEN" | "UNANSWERED" }
  | { kind: "NOT_CHARGED"; reason: NotCharged | "NO_ANSWER_ABOUT_CARD" };

export type RenewalObstacle = "OUTAGE" | "REFUSED" | "REJECTED";

export type RenewalAttempt = { outcome: RenewalOutcome; obstacle: RenewalObstacle | null };

type SubscriptionToRenew = { userId: string; productId: string };

type ClaimedCharge = Extract<RenewalClaim, { kind: "claimed" }>;
type CardlessClaim = Extract<RenewalClaim, { kind: "card-missing" }>;

const notCharged = (
  reason: NotCharged | "NO_ANSWER_ABOUT_CARD",
  obstacle: RenewalObstacle | null = null,
): RenewalAttempt => ({ outcome: { kind: "NOT_CHARGED", reason }, obstacle });

const readEnd = async (id: string): Promise<ChargeEnd> =>
  chargeEndOf(
    await findOrThrow(
      prisma.purchase.findUnique({
        where: { id },
        select: { stage: true, deliveredAt: true, failureCode: true },
      }),
      "Purchase",
    ),
  );

const settleInvoiceOf = async (
  deps: SettlementDeps,
  purchaseId: string,
  providerRef: string,
): Promise<Unanswered | null> => {
  const read = await askMonobank(() => readStatus(deps, providerRef));

  if (read.kind !== "ANSWERED") {
    logger.warn("billing.renewal.invoice_unread", { purchaseId, code: failureCodeOf(read.error) });

    return read;
  }

  const purchase = await findOrThrow(
    prisma.purchase.findUnique({ where: { id: purchaseId } }),
    "Purchase",
  );
  const target = { purchaseId, providerRef, toldStatus: null, toldReturnedCents: 0 };

  await settleReading(deps, purchase, target, read.answer);

  return null;
};

const obstacleOf = (unanswered: Unanswered | null): "OUTAGE" | "REFUSED" | null =>
  unanswered?.kind === "OUTAGE" || unanswered?.kind === "REFUSED" ? unanswered.kind : null;

const isInvalidRequest = (error: unknown): boolean =>
  error instanceof InternalServerError && error.details?.issues !== undefined;

const closeRefusedAccess = async (
  { now }: SettlementDeps,
  purchase: ClaimedPurchase,
  code: UntakenCode,
): Promise<void> => {
  if (await closeUntakenCharge(purchase, code)) {
    const { userId, productId } = purchase;
    const closedAt = now();

    await putOff(
      prisma,
      { userId, productId, status: "PAST_DUE", autoRenew: true, graceEndsAt: { gt: closedAt } },
      closedAt,
      SOON_MS,
    );
  }
};

const settleFailedCall = async (
  deps: SettlementDeps,
  purchase: ClaimedPurchase,
  error: unknown,
): Promise<RenewalObstacle> => {
  const rejection = rejectionOf(error);
  const accessCode = rejection === null ? undefined : CODE_OF_ACCESS_REFUSAL.get(rejection.status);

  if (accessCode !== undefined) {
    await closeRefusedAccess(deps, purchase, accessCode);

    return "REFUSED";
  }

  if (rejection !== null) {
    await noteRefusedCharge(purchase, rejection);

    return "REJECTED";
  }

  if (isInvalidRequest(error)) {
    await closeUntakenCharge(purchase, "REQUEST_INVALID");

    return "REJECTED";
  }

  if (error instanceof TimeoutError || error instanceof BadGatewayError) {
    logger.warn("billing.renewal.charge_unconfirmed", {
      purchaseId: purchase.id,
      code: failureCodeOf(error),
    });

    return "OUTAGE";
  }

  throw error;
};

const isChallenged = ({ challengeUrl, status }: ChargeOutcome): boolean =>
  challengeUrl !== null && (status === "PROCESSING" || status === "AWAITING_PAYMENT");

const settleReply = async (
  deps: SettlementDeps,
  purchase: ClaimedPurchase,
  reply: ChargeOutcome,
): Promise<RenewalObstacle | null> => {
  await holdInvoice(purchase.id, reply.providerRef);

  if (isChallenged(reply)) {
    await declineChallengedCharge(purchase, deps.now);

    return null;
  }

  return obstacleOf(await settleInvoiceOf(deps, purchase.id, reply.providerRef));
};

const decryptCard = ({ encryptedCard, purchase }: ClaimedCharge): string | null => {
  try {
    return decryptCardToken(encryptedCard, purchase.userId);
  } catch {
    return null;
  }
};

const callAndSettle = async (
  deps: SettlementDeps,
  claim: ClaimedCharge,
): Promise<RenewalObstacle | null> => {
  const { purchase } = claim;
  const cardToken = decryptCard(claim);

  if (cardToken === null) {
    await closeUntakenCharge(purchase, "CARD_UNREADABLE");

    return "REJECTED";
  }

  let reply: ChargeOutcome;

  try {
    reply = await deps.payment.chargeStoredCard(toChargeInput(purchase, cardToken));
  } catch (error) {
    return settleFailedCall(deps, purchase, error);
  }

  return settleReply(deps, purchase, reply);
};

const charge = async (deps: SettlementDeps, claim: ClaimedCharge): Promise<RenewalAttempt> => {
  const obstacle = await callAndSettle(deps, claim);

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
    case "not-charged":
      return notCharged(claim.reason);
  }
};

export const attemptRenewal = async (
  deps: SettlementDeps,
  { userId, productId }: SubscriptionToRenew,
): Promise<RenewalAttempt> => {
  const subscription = { userId, productId };
  const claim = await claimRenewal({ ...subscription, now: deps.now() });

  switch (claim.kind) {
    case "claimed":
      return charge(deps, claim);
    case "card-missing":
      return lookForCard(deps, subscription, claim);
    case "not-charged":
      return notCharged(claim.reason);
  }
};

export const renewSubscription = async (
  deps: SettlementDeps,
  subscription: { userId: string; productId: string },
): Promise<RenewalOutcome> => (await attemptRenewal(deps, subscription)).outcome;
