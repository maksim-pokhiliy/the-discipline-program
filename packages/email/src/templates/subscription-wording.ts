import { fillWords } from "@repo/shared";

import { formatAmount, formatKyivDay, formatKyivMoment, paragraphOf } from "../format";
import { letterSetOf } from "../words";
import { type LetterSet } from "../words/en";

import {
  type PaidNoticeFacts,
  type ChargeFailedNoticeFacts,
  type LastDayNoticeFacts,
  type ClosedNoticeFacts,
  type CanceledNoticeFacts,
  type EndsSoonNoticeFacts,
  type ProgramClosedNoticeFacts,
  type NoPasswordNoticeFacts,
  type PasswordReminderNoticeFacts,
  type NewcomerNoticeFacts,
} from "./subscription-facts";
import { type SubscriptionNotice } from "./subscription-notice";

export type * from "./subscription-facts";

export type SubscriptionWording = Pick<SubscriptionNotice, "subject" | "paragraphs">;

const activeRenewalOf = ({ isCanceled, nextChargeAt }: PaidNoticeFacts, set: LetterSet): string => {
  const { lines } = set.texts;

  if (isCanceled) {
    return lines.staysCancelled;
  }

  return nextChargeAt === null
    ? lines.doesNotRenew
    : fillWords(lines.renewsItself, { date: formatKyivDay(nextChargeAt, set) });
};

const renewedRenewalOf = (
  { isCanceled, nextChargeAt }: PaidNoticeFacts,
  set: LetterSet,
): string => {
  const { lines } = set.texts;

  if (isCanceled) {
    return lines.staysCancelled;
  }

  return nextChargeAt === null
    ? lines.noFurtherCharge
    : fillWords(lines.nextCharge, { date: formatKyivDay(nextChargeAt, set) });
};

const paymentReceivedOf = (
  { amountCents, currency, productTitle }: PaidNoticeFacts,
  set: LetterSet,
): string =>
  fillWords(set.texts.lines.paid, {
    amount: formatAmount(amountCents, currency, set),
    program: productTitle,
  });

const accessUntilOf = (
  { accessEndsAt, isInGrace }: { accessEndsAt: Date; isInGrace: boolean },
  set: LetterSet,
): string =>
  fillWords(set.texts.lines.accessUntil, {
    end: isInGrace ? formatKyivMoment(accessEndsAt, set) : formatKyivDay(accessEndsAt, set),
  });

const accessEndedOnOf = (accessEndsAt: Date, set: LetterSet): string =>
  fillWords(set.texts.lines.accessEndedOn, { date: formatKyivDay(accessEndsAt, set) });

const activeAccessOf = (facts: PaidNoticeFacts, set: LetterSet): string =>
  paragraphOf(
    accessUntilOf({ accessEndsAt: facts.accessEndsAt, isInGrace: false }, set),
    activeRenewalOf(facts, set),
  );

const newcomerAccessOf = (facts: NewcomerNoticeFacts, set: LetterSet): string => {
  if (facts.isAccessOver) {
    return accessEndedOnOf(facts.accessEndsAt, set);
  }

  return facts.isInGrace ? accessUntilOf(facts, set) : activeAccessOf(facts, set);
};

const passwordDeadlineOf = (
  { nextChargeAt, isCanceled }: Pick<PaidNoticeFacts, "nextChargeAt" | "isCanceled">,
  set: LetterSet,
): string[] =>
  nextChargeAt === null || isCanceled
    ? []
    : [fillWords(set.texts.lines.noPasswordNoRenewal, { date: formatKyivDay(nextChargeAt, set) })];

export const activeWording = (facts: PaidNoticeFacts, language?: string): SubscriptionWording => {
  const set = letterSetOf(language);

  return {
    subject: fillWords(set.texts.subjects.paid, { program: facts.productTitle }),
    paragraphs: [
      paymentReceivedOf(facts, set),
      activeAccessOf(facts, set),
      ...(facts.isPasswordMissing ? passwordDeadlineOf(facts, set) : []),
    ],
  };
};

export const newcomerWording = (
  facts: NewcomerNoticeFacts,
  language?: string,
): SubscriptionWording => {
  const set = letterSetOf(language);

  return {
    subject: fillWords(set.texts.subjects.paid, { program: facts.productTitle }),
    paragraphs: [
      paymentReceivedOf(facts, set),
      newcomerAccessOf(facts, set),
      set.texts.lines.setPassword,
      ...(facts.isInGrace || facts.isAccessOver ? [] : passwordDeadlineOf(facts, set)),
    ],
  };
};

export const renewedWording = (facts: PaidNoticeFacts, language?: string): SubscriptionWording => {
  const set = letterSetOf(language);
  const { lines, subjects } = set.texts;
  const { amountCents, currency, productTitle: program, accessEndsAt } = facts;

  return {
    subject: fillWords(subjects.renewed, { program }),
    paragraphs: [
      fillWords(lines.charged, { amount: formatAmount(amountCents, currency, set), program }),
      paragraphOf(
        fillWords(lines.accessNowUntil, { date: formatKyivDay(accessEndsAt, set) }),
        renewedRenewalOf(facts, set),
      ),
    ],
  };
};

export const chargeFailedWording = (
  { productTitle: program, graceEndsAt, repeatAt, hasCard }: ChargeFailedNoticeFacts,
  language?: string,
): SubscriptionWording => {
  const set = letterSetOf(language);
  const { lines, subjects } = set.texts;
  const subject = fillWords(subjects.chargeFailed, { program });
  const accessEnd = fillWords(lines.openInGrace, { moment: formatKyivMoment(graceEndsAt, set) });

  if (!hasCard) {
    return {
      subject,
      paragraphs: [fillWords(lines.noCardForPayment, { program }), accessEnd, lines.payWithNewCard],
    };
  }

  return {
    subject,
    paragraphs: [
      fillWords(lines.cardNotCharged, { program }),
      paragraphOf(
        accessEnd,
        fillWords(lines.willTryAgain, { moment: formatKyivMoment(repeatAt, set) }),
      ),
      lines.tryAgainOrNewCard,
    ],
  };
};

export const lastDayWording = (
  { productTitle: program, graceEndsAt, hasCard, hasRetryLeft }: LastDayNoticeFacts,
  language?: string,
): SubscriptionWording => {
  const set = letterSetOf(language);
  const { lines, subjects } = set.texts;
  const subject = fillWords(subjects.lastDay, { program });
  const accessEnd = fillWords(lines.closesOn, { moment: formatKyivMoment(graceEndsAt, set) });

  if (!hasCard) {
    return {
      subject,
      paragraphs: [fillWords(lines.stillNoCard, { program }), accessEnd, lines.payWithNewCard],
    };
  }

  return {
    subject,
    paragraphs: [
      fillWords(lines.triedAgain, { program }),
      paragraphOf(accessEnd, lines.noMoreTries),
      hasRetryLeft ? lines.tryAgainOrNewCard : lines.payWithNewCard,
    ],
  };
};

export const closedWording = (
  { productTitle: program, canBuyAgain }: ClosedNoticeFacts,
  language?: string,
): SubscriptionWording => {
  const { lines, subjects } = letterSetOf(language).texts;

  return {
    subject: fillWords(subjects.closed, { program }),
    paragraphs: [
      fillWords(lines.closedUnpaid, { program }),
      ...(canBuyAgain ? [lines.buyAgainInProfile] : []),
    ],
  };
};

export const canceledWording = (
  { productTitle: program, accessEndsAt, isAccessOver }: CanceledNoticeFacts,
  language?: string,
): SubscriptionWording => {
  const set = letterSetOf(language);
  const { lines, subjects } = set.texts;

  return {
    subject: fillWords(subjects.canceled, { program }),
    paragraphs: [
      paragraphOf(fillWords(lines.youCancelled, { program }), lines.noFurtherCharge),
      isAccessOver
        ? lines.accessEndedAtCancel
        : accessUntilOf({ accessEndsAt, isInGrace: false }, set),
    ],
  };
};

export const endsSoonWording = (
  { productTitle: program, accessEndsAt, canBuyAgain }: EndsSoonNoticeFacts,
  language?: string,
): SubscriptionWording => {
  const set = letterSetOf(language);
  const { lines, subjects } = set.texts;
  const date = formatKyivDay(accessEndsAt, set);

  return {
    subject: fillWords(subjects.endsSoon, { date, program }),
    paragraphs: [
      paragraphOf(fillWords(lines.programEndsOn, { program, date }), lines.doesNotRenew),
      ...(canBuyAgain ? [lines.payNextPeriod] : []),
    ],
  };
};

export const passwordReminderWording = (
  { productTitle: program, accessEndsAt }: PasswordReminderNoticeFacts,
  language?: string,
): SubscriptionWording => {
  const set = letterSetOf(language);
  const { lines, subjects } = set.texts;
  const date = formatKyivDay(accessEndsAt, set);

  return {
    subject: fillWords(subjects.passwordReminder, { date, program }),
    paragraphs: [
      paragraphOf(
        fillWords(lines.paidUntil, { program, moment: formatKyivMoment(accessEndsAt, set) }),
        fillWords(lines.noPasswordNoRenewal, { date }),
      ),
      lines.setPassword,
    ],
  };
};

export const programClosedWording = (
  facts: ProgramClosedNoticeFacts,
  language?: string,
): SubscriptionWording => {
  const set = letterSetOf(language);
  const { lines, subjects } = set.texts;
  const program = facts.productTitle;

  return {
    subject: fillWords(subjects.programClosed, { program }),
    paragraphs: [
      paragraphOf(fillWords(lines.programUnavailable, { program }), lines.noFurtherCharge),
      facts.isAccessOver ? lines.accessEnded : accessUntilOf(facts, set),
    ],
  };
};

export const noPasswordWording = (
  facts: NoPasswordNoticeFacts,
  language?: string,
): SubscriptionWording => {
  const set = letterSetOf(language);
  const { lines, subjects } = set.texts;
  const program = facts.productTitle;

  return {
    subject: fillWords(subjects.noPassword, { program }),
    paragraphs: [
      paragraphOf(fillWords(lines.notRenewedNoPassword, { program }), lines.noMoneyTaken),
      facts.isAccessOver ? accessEndedOnOf(facts.accessEndsAt, set) : accessUntilOf(facts, set),
      ...(facts.canBuyAgain ? [lines.buyAgainOnSite] : []),
    ],
  };
};
