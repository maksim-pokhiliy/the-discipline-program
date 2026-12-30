import { type BillingEmail, type Prisma } from "@prisma/client";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";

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

type EmailVerdict =
  | { kind: "SEND"; content: OwedContent }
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
  { kind, facts }: OwedContent,
  { eventKey, subscription }: ClaimedEmail,
  now: Date,
): boolean => {
  const state = settleSubscription(toSubscriptionState(subscription), now);
  const { status, autoRenew, currentPeriodEnd: periodEnd, graceEndsAt, canceledAt } = state;
  const isRenewing = autoRenew && canceledAt === null;

  switch (kind) {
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

export const judgeEmail = (
  email: ClaimedEmail,
  firstTriedAt: BillingEmail["firstTriedAt"],
  now: Date,
): EmailVerdict => {
  if (email.subscription.user.deletedAt !== null) {
    return { kind: "LAPSED" };
  }

  const content = readOwedContent(email);

  if (content === null) {
    return { kind: "GIVEN_UP", failureCode: FACTS_UNREADABLE };
  }

  const isPastItsMoment = now >= email.lapsesAt;

  if (!isStillTrue(content, email, now) || (isPastItsMoment && firstTriedAt === null)) {
    return { kind: "LAPSED" };
  }

  const isKeyOver = firstTriedAt !== null && firstTriedAt < before(now, KEY_IS_SAFE_MS);

  return isPastItsMoment || isKeyOver
    ? { kind: "GIVEN_UP", failureCode: email.failureCode ?? NO_ANSWER }
    : { kind: "SEND", content };
};
