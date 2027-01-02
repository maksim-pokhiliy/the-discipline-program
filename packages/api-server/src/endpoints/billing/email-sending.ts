import {
  activeWording,
  canceledWording,
  chargeFailedWording,
  closedWording,
  endsSoonWording,
  lastDayWording,
  letterLanguageOf,
  newcomerWording,
  noPasswordWording,
  passwordReminderWording,
  programClosedWording,
  renderEmail,
  renewedWording,
  type SubscriptionNotice,
  subscriptionNoticeEmail,
  type SubscriptionWording,
} from "@repo/email";
import { BadGatewayError, InternalServerError } from "@repo/errors";
import { logger } from "@repo/shared";

import { failureCodeOf, reportBillingProblem } from "./billing-report";
import { type Reply, readReply } from "./email-reply";
import { type SendBillingEmail } from "./email-sender-lazy";
import { programsUrlOf } from "./order-addresses";
import {
  claimEmail,
  giveUpEmail,
  keepOwed,
  type OwedRow,
  readOwed,
  settleEmail,
  takeClaimBack,
  warnNotSent,
} from "./owed-email-records";
import { type ClaimedEmail, judgeEmail, type LetterContent } from "./owed-email-truth";
import { readLetterLink } from "./password-link";
import { athleteProfileUrl } from "./purchase-invoice";
import { type ListResult, type RunBudget } from "./reconciliation";

const MAX_TRIES_OF_REFUSED = 3;
const MAX_SILENCES = 3;
const SOON_LIMIT = 10;
const SOON_MS = 30_000;
const SENDER_FAILED = "SENDER_FAILED";

export type EmailSendingDeps = {
  sendEmail: SendBillingEmail;
  now: () => Date;
};

export type OwedEmailsRequest = RunBudget & {
  limit: number;
  isFirstTryOnly: boolean;
};

export type BillingEmailDeps = {
  sendEmail: SendBillingEmail;
  now?: (() => Date) | undefined;
};

export type BillingEmailApi = {
  sendSoon(): Promise<void>;
};

type Attempt = { count: "done" | "failed" | null; reply: Reply | null };

const wordingOf = ({ kind, facts }: LetterContent, language: string): SubscriptionWording => {
  switch (kind) {
    case "NEWCOMER":
      return newcomerWording(facts, language);
    case "ACTIVE":
      return activeWording(facts, language);
    case "RENEWED":
      return renewedWording(facts, language);
    case "CHARGE_FAILED":
      return chargeFailedWording(facts, language);
    case "LAST_DAY":
      return lastDayWording(facts, language);
    case "CLOSED":
      return closedWording(facts, language);
    case "CANCELED":
      return canceledWording(facts, language);
    case "ENDS_SOON":
      return endsSoonWording(facts, language);
    case "PROGRAM_CLOSED":
      return programClosedWording(facts, language);
    case "NO_PASSWORD":
      return noPasswordWording(facts, language);
    case "PASSWORD_REMINDER":
      return passwordReminderWording(facts, language);
  }
};

const addressesOf = (
  content: LetterContent,
  language: string,
): Pick<SubscriptionNotice, "profileUrl" | "programsUrl" | "passwordLink"> => ({
  profileUrl: athleteProfileUrl(language),
  ...(content.kind === "NEWCOMER" ? { passwordLink: content.passwordLink } : {}),
  ...(content.kind === "NO_PASSWORD" ? { programsUrl: programsUrlOf(language) } : {}),
});

const send = async (
  { sendEmail }: EmailSendingDeps,
  { eventKey: idempotencyKey, locale, subscription }: ClaimedEmail,
  content: LetterContent,
): Promise<Reply> => {
  const to = { email: subscription.user.email };
  const language = letterLanguageOf(locale);
  const email = await renderEmail(subscriptionNoticeEmail, {
    ...wordingOf(content, language),
    ...addressesOf(content, language),
    language,
  });

  try {
    return readReply(await sendEmail({ to, email, idempotencyKey }));
  } catch {
    return { kind: "SILENT", failureCode: SENDER_FAILED };
  }
};

const settleByReply = async (
  owed: OwedRow,
  email: ClaimedEmail,
  reply: Reply,
  now: Date,
): Promise<Attempt> => {
  if (reply.kind === "SENT") {
    await settleEmail(owed, "SENT", now);

    return { count: "done", reply };
  }

  const { kind, failureCode } = reply;

  if (kind === "EMAIL_REFUSED" && email.attempts >= MAX_TRIES_OF_REFUSED) {
    await giveUpEmail(owed, failureCode, now);

    return { count: "failed", reply };
  }

  if (kind === "NOT_CONFIGURED" || kind === "SENDER_REFUSED") {
    await takeClaimBack(owed, email);
  } else {
    await keepOwed(owed, failureCode);
  }

  warnNotSent(owed, failureCode);

  return { count: "failed", reply };
};

const sendOne = async (
  deps: EmailSendingDeps,
  owed: OwedRow,
  isFirstTryOnly: boolean,
): Promise<Attempt> => {
  const email = await claimEmail(owed, deps.now());

  if (email === null) {
    return { count: null, reply: null };
  }

  const link = await readLetterLink(email, deps.now());
  const verdict = judgeEmail(email, link, owed.firstTriedAt, deps.now());

  if (verdict.kind === "SEND") {
    const reply = await send(deps, email, verdict.content);

    return settleByReply(owed, email, reply, deps.now());
  }

  if (verdict.kind === "LAPSED") {
    await settleEmail(owed, "LAPSED", deps.now());

    return { count: "done", reply: null };
  }

  if (isFirstTryOnly) {
    warnNotSent(owed, verdict.failureCode);
  } else {
    await giveUpEmail(owed, verdict.failureCode, deps.now());
  }

  return { count: "failed", reply: null };
};

const countSilences = (silences: number, reply: Reply | null): number => {
  if (reply === null) {
    return silences;
  }

  return reply.kind === "SILENT" ? silences + 1 : 0;
};

const reportStop = (reply: Reply): void => {
  if (reply.kind === "NOT_CONFIGURED") {
    reportBillingProblem(
      "billing.email.not_configured",
      {},
      new InternalServerError(
        "RESEND_API_KEY or EMAIL_FROM is missing or malformed, or EMAIL_REPLY_TO is malformed",
      ),
    );
  } else if (reply.kind === "SENDER_REFUSED") {
    reportBillingProblem(
      "billing.email.sender_refused",
      { failureCode: reply.failureCode },
      new InternalServerError("Resend refused the sender of the billing emails"),
    );
  } else {
    reportBillingProblem(
      "billing.email.sender_unavailable",
      {},
      new BadGatewayError("Resend did not answer the billing emails"),
    );
  }
};

const stopAfter = (reply: Reply | null, silences: number): "REFUSED" | "OUTAGE" | null => {
  if (reply?.kind === "NOT_CONFIGURED" || reply?.kind === "SENDER_REFUSED") {
    return "REFUSED";
  }

  return silences >= MAX_SILENCES ? "OUTAGE" : null;
};

export const sendOwedEmails = async (
  deps: EmailSendingDeps,
  { limit, deadline, isFirstTryOnly }: OwedEmailsRequest,
): Promise<ListResult> => {
  const waiting = await readOwed(deps.now(), limit + 1, isFirstTryOnly);
  const result = { done: 0, failed: 0 };
  let silences = 0;

  for (const owed of waiting.slice(0, limit)) {
    if (deps.now() >= deadline) {
      return { ...result, stoppedBy: "TIME" };
    }

    const { count, reply } = await sendOne(deps, owed, isFirstTryOnly);

    if (count !== null) {
      result[count] += 1;
    }

    silences = countSilences(silences, reply);

    const stoppedBy = stopAfter(reply, silences);

    if (reply !== null && stoppedBy !== null) {
      if (!isFirstTryOnly) {
        reportStop(reply);
      }

      return { ...result, stoppedBy };
    }
  }

  return { ...result, stoppedBy: waiting.length > limit ? "LIMIT" : null };
};

export const createBillingEmailApi = ({
  sendEmail,
  now = () => new Date(),
}: BillingEmailDeps): BillingEmailApi => ({
  sendSoon: async () => {
    try {
      const deadline = new Date(now().getTime() + SOON_MS);

      await sendOwedEmails(
        { sendEmail, now },
        { limit: SOON_LIMIT, deadline, isFirstTryOnly: true },
      );
    } catch (error) {
      logger.warn("billing.email.failed", { code: failureCodeOf(error) });
    }
  },
});
