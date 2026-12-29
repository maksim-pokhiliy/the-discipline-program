import { z } from "zod";

import { Currency } from "@repo/contracts/common";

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

type FactsOfEvent<T extends typeof factsSchema> = Omit<z.infer<T>, "productTitle">;

export type PaidFacts = FactsOfEvent<typeof paidFactsSchema>;
export type ChargeFailedFacts = FactsOfEvent<typeof chargeFailedFactsSchema>;
export type LastDayFacts = FactsOfEvent<typeof lastDayFactsSchema>;
export type ClosedFacts = FactsOfEvent<typeof closedFactsSchema>;
export type CanceledFacts = FactsOfEvent<typeof canceledFactsSchema>;
export type EndsSoonFacts = FactsOfEvent<typeof endsSoonFactsSchema>;
export type ProgramClosedFacts = FactsOfEvent<typeof programClosedFactsSchema>;
