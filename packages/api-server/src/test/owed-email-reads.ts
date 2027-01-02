import { type BillingEmail, type BillingEmailKind } from "@prisma/client";

import {
  canceledFactsSchema,
  chargeFailedFactsSchema,
  closedFactsSchema,
  endsSoonFactsSchema,
  lastDayFactsSchema,
  noPasswordFactsSchema,
  paidFactsSchema,
  passwordReminderFactsSchema,
  programClosedFactsSchema,
} from "../endpoints/billing/owed-email-facts";

import { cleanupRaw } from "./helpers";
import { MS_PER_DAY } from "./purchase-stand";

export const LAPSE_MS = 3 * MS_PER_DAY;

const readFacts = ({ kind, facts }: BillingEmail) => {
  switch (kind) {
    case "ACTIVE":
    case "RENEWED":
      return paidFactsSchema.parse(facts);
    case "CHARGE_FAILED":
      return chargeFailedFactsSchema.parse(facts);
    case "LAST_DAY":
      return lastDayFactsSchema.parse(facts);
    case "CLOSED":
      return closedFactsSchema.parse(facts);
    case "CANCELED":
      return canceledFactsSchema.parse(facts);
    case "ENDS_SOON":
      return endsSoonFactsSchema.parse(facts);
    case "PROGRAM_CLOSED":
      return programClosedFactsSchema.parse(facts);
    case "NO_PASSWORD":
      return noPasswordFactsSchema.parse(facts);
    case "PASSWORD_REMINDER":
      return passwordReminderFactsSchema.parse(facts);
  }
};

type OwedEmail = Pick<BillingEmail, "eventKey" | "kind" | "createdAt" | "lapsesAt"> & {
  facts: ReturnType<typeof readFacts>;
};

export const listOwedEmails = async (userId: string): Promise<OwedEmail[]> => {
  const emails = await cleanupRaw.billingEmail.findMany({
    where: { subscription: { userId } },
    orderBy: [{ createdAt: "asc" }, { eventKey: "asc" }],
  });

  return emails.map((email) => {
    const { eventKey, kind, createdAt, lapsesAt } = email;

    return { eventKey, kind, facts: readFacts(email), createdAt, lapsesAt };
  });
};

export const listOwedKinds = async (userId: string): Promise<BillingEmailKind[]> =>
  (await listOwedEmails(userId)).map(({ kind }) => kind);
