import { type BillingEmail, type Subscription } from "@prisma/client";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/common";
import { letterLanguageOf } from "@repo/email";

import { type TxClient } from "../../db/tx";
import { findOrThrow, toInputJson } from "../../utils";
import { MS_PER_DAY } from "../../utils/date-helpers";

import {
  type CanceledFacts,
  type ChargeFailedFacts,
  type ClosedFacts,
  type EndsSoonFacts,
  type LastDayFacts,
  type NoPasswordFacts,
  type PaidFacts,
  type PasswordReminderFacts,
  type ProgramClosedFacts,
} from "./owed-email-facts";
import { isBuyerDeleted } from "./subscription-now";

const LAPSE_DAYS = 3;

export type BillingEmailEvent =
  | { kind: "ACTIVE" | "RENEWED"; purchaseId: string; facts: PaidFacts }
  | { kind: "CHARGE_FAILED"; graceEndsAt: Date; facts: ChargeFailedFacts }
  | { kind: "LAST_DAY"; graceEndsAt: Date; facts: LastDayFacts }
  | { kind: "CLOSED"; graceEndsAt: Date; facts: ClosedFacts }
  | { kind: "CANCELED"; periodEnd: Date; facts: CanceledFacts }
  | { kind: "ENDS_SOON"; periodEnd: Date; facts: EndsSoonFacts }
  | { kind: "PROGRAM_CLOSED"; periodEnd: Date; facts: ProgramClosedFacts }
  | { kind: "NO_PASSWORD"; periodEnd: Date; facts: NoPasswordFacts };

export type LinkedEmailEvent =
  | { kind: "ACTIVE"; purchaseId: string; facts: PaidFacts }
  | { kind: "PASSWORD_REMINDER"; periodEnd: Date; facts: PasswordReminderFacts };

type WithoutFacts<Owed> = Owed extends BillingEmailEvent | LinkedEmailEvent
  ? Omit<Owed, "facts">
  : never;

export const eventKeyOf = (
  subscriptionId: string,
  event: WithoutFacts<BillingEmailEvent | LinkedEmailEvent>,
): string => {
  switch (event.kind) {
    case "ACTIVE":
      return `active:${event.purchaseId}`;
    case "RENEWED":
      return `renewed:${event.purchaseId}`;
    case "CHARGE_FAILED":
      return `charge-failed:${subscriptionId}:${event.graceEndsAt.toISOString()}`;
    case "LAST_DAY":
      return `last-day:${subscriptionId}:${event.graceEndsAt.toISOString()}`;
    case "CLOSED":
      return `closed:${subscriptionId}:${event.graceEndsAt.toISOString()}`;
    case "CANCELED":
      return `canceled:${subscriptionId}:${event.periodEnd.toISOString()}`;
    case "ENDS_SOON":
      return `ends-soon:${subscriptionId}:${event.periodEnd.toISOString()}`;
    case "PROGRAM_CLOSED":
      return `program-closed:${subscriptionId}:${event.periodEnd.toISOString()}`;
    case "NO_PASSWORD":
      return `no-password:${subscriptionId}:${event.periodEnd.toISOString()}`;
    case "PASSWORD_REMINDER":
      return `password-reminder:${subscriptionId}:${event.periodEnd.toISOString()}`;
  }
};

const lapseOf = (event: BillingEmailEvent, now: Date): Date => {
  const lapsesAt = new Date(now.getTime() + LAPSE_DAYS * MS_PER_DAY);

  switch (event.kind) {
    case "ACTIVE":
    case "RENEWED": {
      const { accessEndsAt } = event.facts;

      return accessEndsAt < lapsesAt ? accessEndsAt : lapsesAt;
    }
    case "CHARGE_FAILED":
      return event.facts.repeatAt;
    case "LAST_DAY":
      return event.graceEndsAt;
    case "CLOSED":
    case "CANCELED":
      return lapsesAt;
    case "ENDS_SOON":
      return event.periodEnd;
    case "PROGRAM_CLOSED":
    case "NO_PASSWORD": {
      const { accessEndsAt } = event.facts;

      return accessEndsAt > lapsesAt ? accessEndsAt : lapsesAt;
    }
  }
};

const readShownTitle = async (
  tx: TxClient,
  { id: productId, title }: { id: string; title: string },
  language: string,
): Promise<string> => {
  if (language === DEFAULT_LOCALE_CODE) {
    return title;
  }

  const translation = await tx.productTranslation.findFirst({
    where: { productId, locale: language, isActive: true, marketingLocale: { isEnabled: true } },
    select: { title: true },
  });

  return translation?.title ?? title;
};

const readLanguageAndTitle = async (
  tx: TxClient,
  subscriptionId: string,
): Promise<{ language: string; productTitle: string }> => {
  const { user, product } = await findOrThrow(
    tx.subscription.findUnique({
      where: { id: subscriptionId },
      select: {
        user: { select: { locale: true } },
        product: { select: { id: true, title: true } },
      },
    }),
    "Subscription",
  );
  const language = letterLanguageOf(user.locale);

  return { language, productTitle: await readShownTitle(tx, product, language) };
};

export type LetterToOwe = Pick<BillingEmail, "eventKey" | "kind" | "lapsesAt"> & {
  facts: (BillingEmailEvent | LinkedEmailEvent)["facts"];
};

export const writeOwedEmail = async (
  tx: TxClient,
  subscriptionId: string,
  { facts, ...letter }: LetterToOwe,
  now: Date,
): Promise<void> => {
  const { language, productTitle } = await readLanguageAndTitle(tx, subscriptionId);

  await tx.billingEmail.createMany({
    data: {
      ...letter,
      subscriptionId,
      facts: toInputJson({ ...facts, productTitle }),
      locale: language,
      createdAt: now,
    },
    skipDuplicates: true,
  });
};

export const oweEmail = async (
  tx: TxClient,
  { id: subscriptionId, userId, provider }: Subscription,
  event: BillingEmailEvent,
  now: Date,
): Promise<void> => {
  if (provider !== "MONOBANK" || (await isBuyerDeleted(tx, userId))) {
    return;
  }

  const { kind, facts } = event;
  const eventKey = eventKeyOf(subscriptionId, event);

  await writeOwedEmail(
    tx,
    subscriptionId,
    { eventKey, kind, facts, lapsesAt: lapseOf(event, now) },
    now,
  );
};
