import { formatAmount, formatKyivDate, formatKyivHour } from "../format";

import { type SubscriptionNotice } from "./subscription-notice";

type NoticeFacts = { productTitle: string };

export type PaidNoticeFacts = NoticeFacts & {
  amountCents: number;
  currency: string;
  accessEndsAt: Date;
  nextChargeAt: Date | null;
  isCanceled: boolean;
};

export type ChargeFailedNoticeFacts = NoticeFacts & {
  graceEndsAt: Date;
  repeatAt: Date;
  hasCard: boolean;
};

export type LastDayNoticeFacts = NoticeFacts & {
  graceEndsAt: Date;
  hasCard: boolean;
  hasRetryLeft: boolean;
};

export type ClosedNoticeFacts = NoticeFacts & { canBuyAgain: boolean };

export type CanceledNoticeFacts = NoticeFacts & {
  accessEndsAt: Date;
  isAccessOver: boolean;
};

export type EndsSoonNoticeFacts = NoticeFacts & {
  accessEndsAt: Date;
  canBuyAgain: boolean;
};

export type ProgramClosedNoticeFacts = NoticeFacts & {
  accessEndsAt: Date;
  isInGrace: boolean;
  isAccessOver: boolean;
};

export type NoPasswordNoticeFacts = NoticeFacts & {
  accessEndsAt: Date;
  isInGrace: boolean;
  isAccessOver: boolean;
  canBuyAgain: boolean;
};

export type NewcomerNoticeFacts = PaidNoticeFacts & { isInGrace: boolean; isAccessOver: boolean };

export type SubscriptionWording = Pick<SubscriptionNotice, "subject" | "paragraphs">;

const TRY_AGAIN_OR_NEW_CARD =
  "To keep your access, open your profile and try the card again, or pay with a new one.";
const NEW_CARD_ONLY = "To keep your access, open your profile and pay with a new card.";
const SET_YOUR_PASSWORD =
  "Your account has no password yet. Set it with the button below, and you can sign in.";
const STAYS_CANCELLED = "Your subscription stays cancelled, so there will be no further charge.";

const activeRenewalOf = ({ isCanceled, nextChargeAt }: PaidNoticeFacts): string => {
  if (isCanceled) {
    return STAYS_CANCELLED;
  }

  return nextChargeAt === null
    ? "It does not renew by itself."
    : `It renews by itself, and the next charge is on ${formatKyivDate(nextChargeAt)}.`;
};

const renewedRenewalOf = ({ isCanceled, nextChargeAt }: PaidNoticeFacts): string => {
  if (isCanceled) {
    return STAYS_CANCELLED;
  }

  return nextChargeAt === null
    ? "There will be no further charge."
    : `The next charge is on ${formatKyivDate(nextChargeAt)}.`;
};

const paymentReceivedOf = ({ amountCents, currency, productTitle }: PaidNoticeFacts): string =>
  `We received your payment of ${formatAmount(amountCents, currency)} for ${productTitle}.`;

const activeAccessOf = (facts: PaidNoticeFacts): string =>
  `Your access lasts until ${formatKyivDate(facts.accessEndsAt)}. ${activeRenewalOf(facts)}`;

const newcomerAccessOf = (facts: NewcomerNoticeFacts): string => {
  if (facts.isAccessOver) {
    return `Your access ended on ${formatKyivDate(facts.accessEndsAt)}.`;
  }

  return facts.isInGrace
    ? `Your access lasts until ${formatKyivHour(facts.accessEndsAt)}.`
    : activeAccessOf(facts);
};

const remainingAccessOf = (facts: ProgramClosedNoticeFacts): string => {
  if (facts.isAccessOver) {
    return "Your access has ended.";
  }

  const end = facts.isInGrace
    ? formatKyivHour(facts.accessEndsAt)
    : formatKyivDate(facts.accessEndsAt);

  return `Your access lasts until ${end}.`;
};

export const activeWording = (facts: PaidNoticeFacts, _language?: string): SubscriptionWording => ({
  subject: `Payment received: ${facts.productTitle}`,
  paragraphs: [paymentReceivedOf(facts), activeAccessOf(facts)],
});

export const newcomerWording = (
  facts: NewcomerNoticeFacts,
  _language?: string,
): SubscriptionWording => ({
  subject: `Payment received: ${facts.productTitle}`,
  paragraphs: [paymentReceivedOf(facts), newcomerAccessOf(facts), SET_YOUR_PASSWORD],
});

export const renewedWording = (
  facts: PaidNoticeFacts,
  _language?: string,
): SubscriptionWording => ({
  subject: `Renewed: ${facts.productTitle}`,
  paragraphs: [
    `We charged ${formatAmount(facts.amountCents, facts.currency)} to your card for ${facts.productTitle}.`,
    `Your access now lasts until ${formatKyivDate(facts.accessEndsAt)}. ${renewedRenewalOf(facts)}`,
  ],
});

export const chargeFailedWording = (
  facts: ChargeFailedNoticeFacts,
  _language?: string,
): SubscriptionWording => {
  const subject = `Payment failed: ${facts.productTitle}`;
  const accessEnd = `Your access stays open for 48 hours until ${formatKyivHour(facts.graceEndsAt)}.`;

  if (!facts.hasCard) {
    return {
      subject,
      paragraphs: [
        `We could not take the payment for ${facts.productTitle}, because we have no card for it.`,
        accessEnd,
        NEW_CARD_ONLY,
      ],
    };
  }

  return {
    subject,
    paragraphs: [
      `We could not charge your card for ${facts.productTitle}.`,
      `${accessEnd} We will try the same card once more after ${formatKyivHour(facts.repeatAt)}.`,
      TRY_AGAIN_OR_NEW_CARD,
    ],
  };
};

export const lastDayWording = (
  facts: LastDayNoticeFacts,
  _language?: string,
): SubscriptionWording => {
  const subject = `Your access is about to close: ${facts.productTitle}`;
  const accessEnd = `Your access closes on ${formatKyivHour(facts.graceEndsAt)}.`;

  if (!facts.hasCard) {
    return {
      subject,
      paragraphs: [`We still have no card for ${facts.productTitle}.`, accessEnd, NEW_CARD_ONLY],
    };
  }

  return {
    subject,
    paragraphs: [
      `We tried your card again for ${facts.productTitle}, and the payment did not go through.`,
      `${accessEnd} We will not charge this card again on our own.`,
      facts.hasRetryLeft ? TRY_AGAIN_OR_NEW_CARD : NEW_CARD_ONLY,
    ],
  };
};

export const closedWording = (
  { productTitle, canBuyAgain }: ClosedNoticeFacts,
  _language?: string,
): SubscriptionWording => ({
  subject: `Your access is closed: ${productTitle}`,
  paragraphs: [
    `We did not receive the payment for ${productTitle}, so your access is closed.`,
    ...(canBuyAgain ? ["To come back, open your profile and buy it again."] : []),
  ],
});

export const canceledWording = (
  facts: CanceledNoticeFacts,
  _language?: string,
): SubscriptionWording => ({
  subject: `Cancelled: ${facts.productTitle}`,
  paragraphs: [
    `You cancelled ${facts.productTitle}. There will be no further charge.`,
    facts.isAccessOver
      ? "Your access ended when you cancelled."
      : `Your access lasts until ${formatKyivDate(facts.accessEndsAt)}.`,
  ],
});

export const endsSoonWording = (
  facts: EndsSoonNoticeFacts,
  _language?: string,
): SubscriptionWording => {
  const date = formatKyivDate(facts.accessEndsAt);

  return {
    subject: `Ending on ${date}: ${facts.productTitle}`,
    paragraphs: [
      `Your access to ${facts.productTitle} ends on ${date}. It does not renew by itself.`,
      ...(facts.canBuyAgain ? ["To continue, open your profile and pay for the next period."] : []),
    ],
  };
};

export const programClosedWording = (
  facts: ProgramClosedNoticeFacts,
  _language?: string,
): SubscriptionWording => ({
  subject: `No more renewals: ${facts.productTitle}`,
  paragraphs: [
    `${facts.productTitle} is no longer available to you, so your subscription will not renew. There will be no further charge.`,
    remainingAccessOf(facts),
  ],
});

export const noPasswordWording = (
  _facts: NoPasswordNoticeFacts,
  _language?: string,
): SubscriptionWording => {
  throw new Error("noPasswordWording is not implemented");
};
