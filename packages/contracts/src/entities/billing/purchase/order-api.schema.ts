import { z } from "zod";

import { Currency } from "../../../common";

const PRICE_ID_PATTERN = /^[a-z0-9]+$/;
const MAX_NAME_LENGTH = 120;
const NAME_PATTERN = /^[^\p{Cc}\p{Cs}\u202A-\u202E\u2066-\u2069]*$/u;
const LETTER_OR_DIGIT_PATTERN = /[\p{L}\p{Nd}]/u;
const MAX_EMAIL_LENGTH = 320;
const MIN_LOCALE_LENGTH = 2;
const MAX_LOCALE_LENGTH = 35;
const LOCALE_PATTERN = /^[a-z0-9-]+$/;
const MAX_SECRET_LENGTH = 200;

const orderEmailSchema = z
  .string()
  .transform((value) => value.trim().toLowerCase())
  .pipe(z.string().email().max(MAX_EMAIL_LENGTH));

const orderLocaleSchema = z
  .string()
  .min(MIN_LOCALE_LENGTH)
  .max(MAX_LOCALE_LENGTH)
  .regex(LOCALE_PATTERN);

const orderSecretSchema = z.string().min(1).max(MAX_SECRET_LENGTH);

const answeredDateSchema = z.union([z.string(), z.date()]).pipe(z.coerce.date());

export const startOrderRequestSchema = z
  .object({
    priceId: z.string().cuid().regex(PRICE_ID_PATTERN),
    autoRenew: z.boolean(),
    name: z
      .string()
      .trim()
      .min(1)
      .max(MAX_NAME_LENGTH)
      .regex(NAME_PATTERN)
      .regex(LETTER_OR_DIGIT_PATTERN),
    email: orderEmailSchema,
    locale: orderLocaleSchema,
  })
  .strict();

export const startOrderResponseSchema = z.discriminatedUnion("outcome", [
  z
    .object({
      outcome: z.literal("PAGE"),
      pageUrl: z.string().url(),
      expiresAt: answeredDateSchema,
    })
    .strict(),
  z.object({ outcome: z.literal("SIGN_IN"), signInUrl: z.string().url() }).strict(),
  z.object({ outcome: z.literal("SET_PASSWORD") }).strict(),
  z.object({ outcome: z.literal("WRITE_TO_US") }).strict(),
]);

export const orderStatusRequestSchema = z.object({ secret: orderSecretSchema }).strict();

const orderedProgramSchema = z
  .object({
    productId: z.string().cuid(),
    slug: z.string(),
    title: z.string(),
  })
  .strict();

const orderAccessSchema = z
  .object({
    endsAt: answeredDateSchema,
    nextChargeAt: answeredDateSchema.nullable(),
  })
  .strict();

const orderAccountSchema = z.discriminatedUnion("hasPassword", [
  z.object({ hasPassword: z.literal(false), email: z.string().email() }).strict(),
  z.object({ hasPassword: z.literal(true) }).strict(),
]);

const orderRetrySchema = z
  .object({
    program: orderedProgramSchema,
    priceId: z.string().cuid(),
    autoRenew: z.boolean(),
    name: z.string().nullable(),
    email: z.string().email().nullable(),
  })
  .strict();

export const orderStatusResponseSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("CHECKING"), locale: orderLocaleSchema }).strict(),
  z
    .object({
      state: z.literal("RECEIVED"),
      locale: orderLocaleSchema,
      program: orderedProgramSchema,
      amountCents: z.number().int(),
      currency: z.nativeEnum(Currency),
      access: orderAccessSchema.nullable(),
      account: orderAccountSchema,
    })
    .strict(),
  z
    .object({
      state: z.literal("NOT_PAID"),
      locale: orderLocaleSchema,
      retry: orderRetrySchema,
    })
    .strict(),
]);

export const fixOrderEmailRequestSchema = z
  .object({ secret: orderSecretSchema, email: orderEmailSchema })
  .strict();

export const fixOrderEmailResponseSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("FIXED"), email: z.string().email() }).strict(),
  z.object({ outcome: z.literal("PASSWORD_SET") }).strict(),
  z.object({ outcome: z.literal("WRITE_TO_US") }).strict(),
]);

export const sendOrderLetterRequestSchema = z.object({ secret: orderSecretSchema }).strict();

export const sendOrderLetterResponseSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("SENT") }).strict(),
  z.object({ outcome: z.literal("PASSWORD_SET") }).strict(),
]);

export const orderIdParamsSchema = z.object({ orderId: z.string().min(1) });
