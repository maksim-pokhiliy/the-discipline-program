import { BadGatewayError, InternalServerError, TimeoutError } from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import type { ChargeOutcome, PurchaseStatus } from "../../infrastructure/payment";
import { findOrThrow } from "../../utils";

import { CODE_OF_ACCESS_REFUSAL, failureCodeOf, rejectionOf } from "./billing-report";
import { decryptCardToken } from "./card-token-cipher";
import { type ChargeEnd, chargeEndOf } from "./charge-verdict";
import { readStatus, type SettlementDeps } from "./payment-confirmation";
import { settleReading } from "./payment-settlement";
import { type ClaimedPurchase } from "./purchase-claim";
import { toChargeInput } from "./purchase-invoice";
import { askMonobank, type Unanswered } from "./purchase-work";
import { holdInvoice } from "./renewal-invoice";
import { closeUntakenCharge, noteRefusedCharge } from "./renewal-outcome";

export type RenewalObstacle = "OUTAGE" | "REFUSED" | "REJECTED";

type ClaimedCharge = { purchase: ClaimedPurchase; encryptedCard: string };

type ChallengedReply = ChargeOutcome & { challengeUrl: string };

export type SettleChallenge = (purchase: ClaimedPurchase, reply: ChallengedReply) => Promise<void>;

export const readEnd = async (id: string): Promise<ChargeEnd> =>
  chargeEndOf(
    await findOrThrow(
      prisma.purchase.findUnique({
        where: { id },
        select: { stage: true, deliveredAt: true, failureCode: true },
      }),
      "Purchase",
    ),
  );

export const settleInvoiceOf = async (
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

export const obstacleOf = (
  unanswered: Pick<Unanswered, "kind"> | null,
): "OUTAGE" | "REFUSED" | null =>
  unanswered?.kind === "OUTAGE" || unanswered?.kind === "REFUSED" ? unanswered.kind : null;

const isInvalidRequest = (error: unknown): boolean =>
  error instanceof InternalServerError && error.details?.issues !== undefined;

const settleFailedCall = async (
  { now }: SettlementDeps,
  purchase: ClaimedPurchase,
  error: unknown,
): Promise<RenewalObstacle> => {
  const rejection = rejectionOf(error);
  const accessCode = rejection === null ? undefined : CODE_OF_ACCESS_REFUSAL.get(rejection.status);

  if (accessCode !== undefined) {
    await closeUntakenCharge(purchase, accessCode, now);

    return "REFUSED";
  }

  if (rejection !== null) {
    await noteRefusedCharge(purchase, rejection);

    return "REJECTED";
  }

  if (isInvalidRequest(error)) {
    await closeUntakenCharge(purchase, "REQUEST_INVALID", now);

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

export const isWaitingForAthlete = (status: PurchaseStatus): boolean =>
  status === "PROCESSING" || status === "AWAITING_PAYMENT";

const isChallenged = (reply: ChargeOutcome): reply is ChallengedReply =>
  reply.challengeUrl !== null && isWaitingForAthlete(reply.status);

const settleReply = async (
  deps: SettlementDeps,
  purchase: ClaimedPurchase,
  reply: ChargeOutcome,
  settleChallenge: SettleChallenge,
): Promise<RenewalObstacle | null> => {
  await holdInvoice(purchase.id, reply.providerRef);

  if (isChallenged(reply)) {
    await settleChallenge(purchase, reply);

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

export const callAndSettle = async (
  deps: SettlementDeps,
  claim: ClaimedCharge,
  settleChallenge: SettleChallenge,
): Promise<RenewalObstacle | null> => {
  const { purchase } = claim;
  const cardToken = decryptCard(claim);

  if (cardToken === null) {
    await closeUntakenCharge(purchase, "CARD_UNREADABLE", deps.now);

    return "REJECTED";
  }

  let reply: ChargeOutcome;

  try {
    reply = await deps.payment.chargeStoredCard(toChargeInput(purchase, cardToken));
  } catch (error) {
    return settleFailedCall(deps, purchase, error);
  }

  return settleReply(deps, purchase, reply, settleChallenge);
};
