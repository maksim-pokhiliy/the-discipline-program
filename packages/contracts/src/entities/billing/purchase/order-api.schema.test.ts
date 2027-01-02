import { describe, expect, it } from "vitest";

import {
  fixOrderEmailRequestSchema,
  fixOrderEmailResponseSchema,
  orderStatusRequestSchema,
  orderStatusResponseSchema,
  sendOrderLetterRequestSchema,
  sendOrderLetterResponseSchema,
  startOrderRequestSchema,
  startOrderResponseSchema,
} from "./order-api.schema";

const CUID = "cjld2cjxh0000qzrmn831i7rn";
const EMAIL = "anna@example.com";
const SECRET = "s".repeat(43);

const START = {
  priceId: CUID,
  autoRenew: false,
  name: "Anna",
  email: EMAIL,
  locale: "uk",
};

const parsesWith = (overrides: Record<string, unknown>): boolean =>
  startOrderRequestSchema.safeParse({ ...START, ...overrides }).success;

describe("the request of a start", () => {
  it("gives the address in lower case and without the spaces around it", () => {
    expect(startOrderRequestSchema.parse({ ...START, email: "  Anna@Example.COM " })).toEqual(
      START,
    );
  });

  it.each([
    ["over 320 characters", `${"a".repeat(309)}@example.com`],
    ["without a domain", "anna@"],
    ["without the sign", "anna.example.com"],
    ["empty", ""],
    ["of spaces", "   "],
  ])("refuses an address %s", (_name, email) => {
    expect(parsesWith({ email })).toBe(false);
    expect(parsesWith({})).toBe(true);
  });

  it("trims the name and takes 1 to 120 characters of it", () => {
    expect(startOrderRequestSchema.parse({ ...START, name: "  Anna " }).name).toBe("Anna");
    expect(parsesWith({ name: ` ${"a".repeat(120)} ` })).toBe(true);
    expect(parsesWith({ name: "a".repeat(121) })).toBe(false);
    expect(parsesWith({ name: "   " })).toBe(false);
    expect(parsesWith({ name: "" })).toBe(false);
  });

  it.each([
    ["a price that is no cuid", { priceId: "42" }],
    ["a renewal that is not told", { autoRenew: undefined }],
    ["a renewal told by a word", { autoRenew: "true" }],
    ["a key it does not know", { amountCents: 1 }],
  ])("refuses %s", (_name, overrides) => {
    expect(parsesWith(overrides)).toBe(false);
  });

  it.each(["uk", "en", "pt-br"])("takes the language %s", (locale) => {
    expect(parsesWith({ locale })).toBe(true);
  });

  it.each(["UK", "u", "u".repeat(36), "u_k", ""])("refuses the language '%s'", (locale) => {
    expect(parsesWith({ locale })).toBe(false);
  });
});

describe.each([
  ["the status", orderStatusRequestSchema, {}],
  ["the letter", sendOrderLetterRequestSchema, {}],
  ["another address", fixOrderEmailRequestSchema, { email: EMAIL }],
])("the request of %s", (_name, schema, rest) => {
  it("takes a secret of 1 to 200 characters whatever they are, and nothing else", () => {
    const parses = (body: Record<string, unknown>) =>
      schema.safeParse({ ...rest, ...body }).success;

    expect(
      ["x", "not a secret!", SECRET, "x".repeat(200)].map((secret) => parses({ secret })),
    ).toEqual([true, true, true, true]);
    expect([{}, { secret: "" }, { secret: 1 }, { secret: "x".repeat(201) }].map(parses)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(parses({ secret: SECRET, orderId: CUID })).toBe(false);
  });
});

describe("the request of another address", () => {
  it("normalises the address as the start does", () => {
    expect(
      fixOrderEmailRequestSchema.parse({ secret: SECRET, email: "  Anna@Example.COM " }),
    ).toEqual({ secret: SECRET, email: EMAIL });
  });
});

const ENDS_AT = new Date("2027-01-28T12:05:00.000Z");
const PROGRAM = { productId: CUID, slug: "strength-base", title: "Strength Base" };
const RECEIVED = {
  state: "RECEIVED",
  locale: "uk",
  program: PROGRAM,
  amountCents: 150_000,
  currency: "UAH",
  access: { endsAt: ENDS_AT, nextChargeAt: null },
  account: { hasPassword: false, email: EMAIL },
};
const NOT_PAID = {
  state: "NOT_PAID",
  locale: "uk",
  retry: { program: PROGRAM, priceId: CUID, autoRenew: true, name: "Anna", email: EMAIL },
};

const ANSWERS = [
  [
    "a page",
    startOrderResponseSchema,
    { outcome: "PAGE", pageUrl: "https://bank.example.test/1", expiresAt: ENDS_AT },
  ],
  [
    "a sign-in",
    startOrderResponseSchema,
    { outcome: "SIGN_IN", signInUrl: "https://platform.example.test/athlete/checkout/1" },
  ],
  ["a password to set", startOrderResponseSchema, { outcome: "SET_PASSWORD" }],
  ["no way to buy here", startOrderResponseSchema, { outcome: "WRITE_TO_US" }],
  ["a check", orderStatusResponseSchema, { state: "CHECKING", locale: "uk" }],
  ["a received payment", orderStatusResponseSchema, RECEIVED],
  [
    "a received payment without its end",
    orderStatusResponseSchema,
    { ...RECEIVED, access: null, account: { hasPassword: true } },
  ],
  ["no payment", orderStatusResponseSchema, NOT_PAID],
  [
    "no payment of an account holder",
    orderStatusResponseSchema,
    { ...NOT_PAID, retry: { ...NOT_PAID.retry, name: null, email: null } },
  ],
  ["a fixed address", fixOrderEmailResponseSchema, { outcome: "FIXED", email: EMAIL }],
  ["an address too late to fix", fixOrderEmailResponseSchema, { outcome: "PASSWORD_SET" }],
  ["an address not to fix here", fixOrderEmailResponseSchema, { outcome: "WRITE_TO_US" }],
  ["a sent letter", sendOrderLetterResponseSchema, { outcome: "SENT" }],
  ["a letter nobody needs", sendOrderLetterResponseSchema, { outcome: "PASSWORD_SET" }],
] as const;

describe("an answer", () => {
  it.each(ANSWERS)("holds the fields of its kind and no other: %s", (_name, schema, answer) => {
    expect(schema.parse(answer)).toEqual(answer);
    expect(schema.safeParse({ ...answer, orderId: CUID }).success).toBe(false);
  });

  it.each([
    ["the start", startOrderResponseSchema, { outcome: "PAID" }],
    ["the status", orderStatusResponseSchema, { state: "PAID", locale: "uk" }],
    ["another address", fixOrderEmailResponseSchema, { outcome: "SENT" }],
    ["the letter", sendOrderLetterResponseSchema, { outcome: "GONE" }],
  ])("of an unknown kind is refused: %s", (_name, schema, answer) => {
    expect(schema.safeParse(answer).success).toBe(false);
  });

  it("does not hold the address of an account with a password", () => {
    expect(
      orderStatusResponseSchema.safeParse({
        ...RECEIVED,
        account: { hasPassword: true, email: EMAIL },
      }).success,
    ).toBe(false);
  });

  it("gives its dates as dates from a date and from the text of one", () => {
    const access = { endsAt: ENDS_AT, nextChargeAt: ENDS_AT };
    const asText = JSON.parse(JSON.stringify({ ...RECEIVED, access }));

    expect(asText.access.endsAt).toBe("2027-01-28T12:05:00.000Z");
    expect(orderStatusResponseSchema.parse(asText)).toEqual({ ...RECEIVED, access });
    expect(
      startOrderResponseSchema.parse({
        outcome: "PAGE",
        pageUrl: "https://bank.example.test/1",
        expiresAt: ENDS_AT.toISOString(),
      }),
    ).toMatchObject({ expiresAt: ENDS_AT });
  });
});
