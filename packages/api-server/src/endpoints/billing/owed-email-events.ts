import { type Purchase, type Subscription } from "@prisma/client";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";

import { type TxClient } from "../../db/tx";

import { oweEmail } from "./owed-email";
import { paidFactsOf, type ProgramClosedFacts } from "./owed-email-facts";
import { countDeclinedAttempts, MAX_OWN_ATTEMPTS } from "./own-charge-rules";
import { canBuyAgain } from "./own-subscriptions";
import { hasNoPassword, oweLetterWithLinkInTx } from "./password-link";
import { canceledAccessEnd } from "./subscription-state-machine";
import { type SubscriptionState } from "./subscription-state-machine.types";

type AppliedPurchase = Pick<Purchase, "id" | "kind" | "amountCents" | "currency">;

export const owePaid = async (
  tx: TxClient,
  paid: Subscription,
  purchase: AppliedPurchase,
  isPeriodOver: boolean,
  now: Date,
): Promise<void> => {
  const { id: purchaseId, kind } = purchase;
  const facts = paidFactsOf(paid, purchase);

  if (kind !== "RENEWAL" && (await hasNoPassword(tx, paid.userId))) {
    await oweLetterWithLinkInTx(tx, paid, { kind: "ACTIVE", purchaseId, facts }, now);
  } else if (!isPeriodOver) {
    await oweEmail(
      tx,
      paid,
      { kind: kind === "RENEWAL" ? "RENEWED" : "ACTIVE", purchaseId, facts },
      now,
    );
  }
};

export const oweChargeFailed = async (
  tx: TxClient,
  opened: Subscription,
  now: Date,
): Promise<void> => {
  const { graceEndsAt, nextChargeAt: repeatAt, cardToken } = opened;

  if (graceEndsAt === null || repeatAt === null) {
    return;
  }

  const facts = { graceEndsAt, repeatAt, hasCard: cardToken !== null };

  await oweEmail(tx, opened, { kind: "CHARGE_FAILED", graceEndsAt, facts }, now);
};

export const oweLastDay = async (
  tx: TxClient,
  subscription: Subscription,
  now: Date,
): Promise<void> => {
  const { status, autoRenew, graceEndsAt, cardToken } = subscription;

  if (status !== "PAST_DUE" || !autoRenew || graceEndsAt === null || now >= graceEndsAt) {
    return;
  }

  const hasRetryLeft = (await countDeclinedAttempts(tx, subscription, now)) < MAX_OWN_ATTEMPTS;
  const facts = { graceEndsAt, hasCard: cardToken !== null, hasRetryLeft };

  await oweEmail(tx, subscription, { kind: "LAST_DAY", graceEndsAt, facts }, now);
};

export const oweClosed = async (
  tx: TxClient,
  before: Subscription,
  after: Pick<SubscriptionState, "status">,
  now: Date,
): Promise<void> => {
  const { id, userId, status, autoRenew, graceEndsAt, canceledAt } = before;
  const isGraceOver = status === "PAST_DUE" && after.status === SubscriptionStatus.EXPIRED;

  if (!isGraceOver || !autoRenew || canceledAt !== null || graceEndsAt === null) {
    return;
  }

  const facts = { graceEndsAt, canBuyAgain: await canBuyAgain(tx, userId, id, now) };

  await oweEmail(tx, before, { kind: "CLOSED", graceEndsAt, facts }, now);
};

export const oweEndsSoon = async (
  tx: TxClient,
  subscription: Subscription,
  now: Date,
): Promise<void> => {
  const { id, userId, currentPeriodEnd: periodEnd } = subscription;
  const facts = {
    accessEndsAt: periodEnd,
    canBuyAgain: await canBuyAgain(tx, userId, id, now),
  };

  await oweEmail(tx, subscription, { kind: "ENDS_SOON", periodEnd, facts }, now);
};

export const owePasswordReminder = async (
  tx: TxClient,
  subscription: Subscription,
  now: Date,
): Promise<void> => {
  const { currentPeriodEnd: periodEnd } = subscription;
  const facts = { accessEndsAt: periodEnd };

  await oweLetterWithLinkInTx(
    tx,
    subscription,
    { kind: "PASSWORD_REMINDER", periodEnd, facts },
    now,
  );
};

const accessAfterStopOf = (
  { status, currentPeriodEnd, graceEndsAt }: SubscriptionState,
  now: Date,
): Pick<ProgramClosedFacts, "accessEndsAt" | "isInGrace" | "isAccessOver"> => {
  const isInGrace = status === SubscriptionStatus.PAST_DUE;
  const accessEndsAt = isInGrace ? (graceEndsAt ?? currentPeriodEnd) : currentPeriodEnd;

  return { accessEndsAt, isInGrace, isAccessOver: accessEndsAt <= now };
};

export const oweProgramClosed = async (
  tx: TxClient,
  before: Subscription,
  after: SubscriptionState,
  now: Date,
): Promise<void> => {
  const { currentPeriodEnd: periodEnd } = after;
  const facts = accessAfterStopOf(after, now);

  await oweEmail(tx, before, { kind: "PROGRAM_CLOSED", periodEnd, facts }, now);
};

export const oweNoPassword = async (
  tx: TxClient,
  before: Subscription,
  after: SubscriptionState,
  now: Date,
): Promise<void> => {
  const { id, userId } = before;
  const { currentPeriodEnd: periodEnd } = after;
  const facts = {
    ...accessAfterStopOf(after, now),
    canBuyAgain: await canBuyAgain(tx, userId, id, now),
  };

  await oweEmail(tx, before, { kind: "NO_PASSWORD", periodEnd, facts }, now);
};

export const oweCanceled = async (
  tx: TxClient,
  before: Subscription,
  after: SubscriptionState,
  now: Date,
): Promise<void> => {
  const wasRunning = before.status === "ACTIVE" || before.status === "PAST_DUE";

  if (!wasRunning || after.status !== SubscriptionStatus.CANCELED) {
    return;
  }

  const accessEndsAt = canceledAccessEnd(after);
  const facts = { accessEndsAt, isAccessOver: accessEndsAt <= now };

  await oweEmail(tx, before, { kind: "CANCELED", periodEnd: after.currentPeriodEnd, facts }, now);
};
