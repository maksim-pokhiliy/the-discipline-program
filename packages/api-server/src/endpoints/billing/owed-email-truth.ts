import { type BillingEmail, type Prisma } from "@prisma/client";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";
import {
  type NewcomerNoticeFacts,
  type PaidNoticeFacts,
  type SubscriptionNotice,
} from "@repo/email";

import { eventKeyOf } from "./owed-email";
import { type CanceledFacts, type OwedContent, readOwedContent } from "./owed-email-facts";
import { accessEndOf } from "./paid-period";
import { before } from "./reconciliation-lists";
import { settleSubscription, toSubscriptionState } from "./subscription-now";
import { type SubscriptionState } from "./subscription-state-machine.types";

const KEY_IS_SAFE_MS = 23 * 60 * 60_000;
const FACTS_UNREADABLE = "FACTS_UNREADABLE";
const NO_ANSWER = "NO_ANSWER";

export const claimedEmailInclude = {
  subscription: { include: { user: { select: { email: true, deletedAt: true } } } },
} satisfies Prisma.BillingEmailInclude;

export type ClaimedEmail = Prisma.BillingEmailGetPayload<{ include: typeof claimedEmailInclude }>;

export type PasswordLink = NonNullable<SubscriptionNotice["passwordLink"]>;

export type LetterLink =
  | { kind: "NONE" }
  | { kind: "DEAD" }
  | { kind: "LIVE"; passwordLink: PasswordLink };

export type LetterContent =
  | OwedContent
  | { kind: "NEWCOMER"; facts: NewcomerNoticeFacts; passwordLink: PasswordLink };

type EmailVerdict =
  | { kind: "SEND"; content: LetterContent }
  | { kind: "LAPSED" }
  | { kind: "GIVEN_UP"; failureCode: string };

const isEndStillAsTold = (
  { accessEndsAt, isAccessOver }: CanceledFacts,
  state: SubscriptionState,
  now: Date,
): boolean => {
  if (isAccessOver) {
    return true;
  }

  const accessEnd = accessEndOf(state);

  return accessEndsAt > now && (accessEnd === null || accessEnd >= accessEndsAt);
};

const isStillTrue = (
  { kind, facts }: LetterContent,
  { eventKey, subscription }: ClaimedEmail,
  now: Date,
): boolean => {
  const state = settleSubscription(toSubscriptionState(subscription), now);
  const { status, autoRenew, currentPeriodEnd: periodEnd, graceEndsAt, canceledAt } = state;
  const isRenewing = autoRenew && canceledAt === null;

  switch (kind) {
    case "NEWCOMER":
      return true;
    case "ACTIVE":
    case "RENEWED":
      return periodEnd >= facts.accessEndsAt && isRenewing === (facts.nextChargeAt !== null);
    case "CHARGE_FAILED":
    case "LAST_DAY":
      return (
        status === SubscriptionStatus.PAST_DUE &&
        autoRenew &&
        graceEndsAt?.getTime() === facts.graceEndsAt.getTime()
      );
    case "CLOSED":
      return status === SubscriptionStatus.EXPIRED;
    case "CANCELED":
      return (
        canceledAt !== null &&
        isEndStillAsTold(facts, state, now) &&
        eventKey === eventKeyOf(subscription.id, { kind, periodEnd })
      );
    case "ENDS_SOON":
      return (
        status === SubscriptionStatus.ACTIVE &&
        !autoRenew &&
        eventKey === eventKeyOf(subscription.id, { kind, periodEnd })
      );
    case "PROGRAM_CLOSED":
      return (
        !autoRenew &&
        isEndStillAsTold(facts, state, now) &&
        eventKey === eventKeyOf(subscription.id, { kind, periodEnd })
      );
  }
};

const isPastItsMoment = (
  { kind, facts }: LetterContent,
  { lapsesAt }: ClaimedEmail,
  now: Date,
): boolean => now >= lapsesAt || (kind === "ACTIVE" && now >= facts.accessEndsAt);

const newcomerFactsOf = (
  { productTitle, amountCents, currency }: PaidNoticeFacts,
  { subscription }: ClaimedEmail,
  now: Date,
): NewcomerNoticeFacts => {
  const state = settleSubscription(toSubscriptionState(subscription), now);
  const { status, currentPeriodEnd } = state;
  const accessEnd = accessEndOf(state);
  const accessEndsAt = accessEnd ?? currentPeriodEnd;

  return {
    productTitle,
    amountCents,
    currency,
    accessEndsAt,
    nextChargeAt: accessEnd === null ? currentPeriodEnd : null,
    isCanceled: status === SubscriptionStatus.CANCELED,
    isInGrace: status === SubscriptionStatus.PAST_DUE,
    isAccessOver: accessEndsAt <= now,
  };
};

const contentNow = (
  content: OwedContent,
  email: ClaimedEmail,
  link: LetterLink,
  now: Date,
): LetterContent =>
  content.kind === "ACTIVE" && link.kind === "LIVE"
    ? {
        kind: "NEWCOMER",
        facts: newcomerFactsOf(content.facts, email, now),
        passwordLink: link.passwordLink,
      }
    : content;

export const judgeEmail = (
  email: ClaimedEmail,
  link: LetterLink,
  firstTriedAt: BillingEmail["firstTriedAt"],
  now: Date,
): EmailVerdict => {
  if (email.subscription.user.deletedAt !== null || link.kind === "DEAD") {
    return { kind: "LAPSED" };
  }

  const owed = readOwedContent(email);

  if (owed === null) {
    return { kind: "GIVEN_UP", failureCode: FACTS_UNREADABLE };
  }

  const content = contentNow(owed, email, link, now);
  const isPast = isPastItsMoment(content, email, now);

  if (!isStillTrue(content, email, now) || (isPast && firstTriedAt === null)) {
    return { kind: "LAPSED" };
  }

  const isKeyOver = firstTriedAt !== null && firstTriedAt < before(now, KEY_IS_SAFE_MS);

  return isPast || isKeyOver
    ? { kind: "GIVEN_UP", failureCode: email.failureCode ?? NO_ANSWER }
    : { kind: "SEND", content };
};
