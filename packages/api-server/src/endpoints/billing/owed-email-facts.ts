import { type BillingEmail, type Purchase, type Subscription } from "@prisma/client";
import { z } from "zod";

import { Currency } from "@repo/contracts/common";

import { CURRENCY_MAP } from "../../mappers/common";

const factsSchema = z.object({ productTitle: z.string() });

export const paidFactsSchema = factsSchema.extend({
  amountCents: z.number().int(),
  currency: z.nativeEnum(Currency),
  accessEndsAt: z.coerce.date(),
  nextChargeAt: z.coerce.date().nullable(),
  isCanceled: z.boolean(),
});

export const chargeFailedFactsSchema = factsSchema.extend({
  graceEndsAt: z.coerce.date(),
  repeatAt: z.coerce.date(),
  hasCard: z.boolean(),
});

export const lastDayFactsSchema = factsSchema.extend({
  graceEndsAt: z.coerce.date(),
  hasCard: z.boolean(),
  hasRetryLeft: z.boolean(),
});

export const closedFactsSchema = factsSchema.extend({
  graceEndsAt: z.coerce.date(),
  canBuyAgain: z.boolean(),
});

export const canceledFactsSchema = factsSchema.extend({
  accessEndsAt: z.coerce.date(),
  isAccessOver: z.boolean(),
});

export const endsSoonFactsSchema = factsSchema.extend({
  accessEndsAt: z.coerce.date(),
  canBuyAgain: z.boolean(),
});

export const programClosedFactsSchema = factsSchema.extend({
  accessEndsAt: z.coerce.date(),
  isInGrace: z.boolean(),
  isAccessOver: z.boolean(),
});

export const noPasswordFactsSchema = factsSchema.extend({
  accessEndsAt: z.coerce.date(),
  isInGrace: z.boolean(),
  isAccessOver: z.boolean(),
  canBuyAgain: z.boolean(),
});

export const passwordReminderFactsSchema = factsSchema.extend({
  accessEndsAt: z.coerce.date(),
});

const owedContentSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ACTIVE"), facts: paidFactsSchema }),
  z.object({ kind: z.literal("RENEWED"), facts: paidFactsSchema }),
  z.object({ kind: z.literal("CHARGE_FAILED"), facts: chargeFailedFactsSchema }),
  z.object({ kind: z.literal("LAST_DAY"), facts: lastDayFactsSchema }),
  z.object({ kind: z.literal("CLOSED"), facts: closedFactsSchema }),
  z.object({ kind: z.literal("CANCELED"), facts: canceledFactsSchema }),
  z.object({ kind: z.literal("ENDS_SOON"), facts: endsSoonFactsSchema }),
  z.object({ kind: z.literal("PROGRAM_CLOSED"), facts: programClosedFactsSchema }),
  z.object({ kind: z.literal("NO_PASSWORD"), facts: noPasswordFactsSchema }),
  z.object({ kind: z.literal("PASSWORD_REMINDER"), facts: passwordReminderFactsSchema }),
]);

export type OwedContent = z.infer<typeof owedContentSchema>;

export const readOwedContent = ({
  kind,
  facts,
}: Pick<BillingEmail, "kind" | "facts">): OwedContent | null =>
  owedContentSchema.safeParse({ kind, facts }).data ?? null;

type FactsOfEvent<T extends typeof factsSchema> = Omit<z.infer<T>, "productTitle">;

export type PaidFacts = FactsOfEvent<typeof paidFactsSchema>;
export type ChargeFailedFacts = FactsOfEvent<typeof chargeFailedFactsSchema>;
export type LastDayFacts = FactsOfEvent<typeof lastDayFactsSchema>;
export type ClosedFacts = FactsOfEvent<typeof closedFactsSchema>;
export type CanceledFacts = FactsOfEvent<typeof canceledFactsSchema>;
export type EndsSoonFacts = FactsOfEvent<typeof endsSoonFactsSchema>;
export type ProgramClosedFacts = FactsOfEvent<typeof programClosedFactsSchema>;
export type NoPasswordFacts = FactsOfEvent<typeof noPasswordFactsSchema>;
export type PasswordReminderFacts = FactsOfEvent<typeof passwordReminderFactsSchema>;

export const paidFactsOf = (
  { status, autoRenew, currentPeriodEnd: accessEndsAt }: Subscription,
  { amountCents, currency }: Pick<Purchase, "amountCents" | "currency">,
): PaidFacts => ({
  amountCents,
  currency: CURRENCY_MAP[currency],
  accessEndsAt,
  nextChargeAt: status === "ACTIVE" && autoRenew ? accessEndsAt : null,
  isCanceled: status === "CANCELED",
});
