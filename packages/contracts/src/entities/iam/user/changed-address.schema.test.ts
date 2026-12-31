import { describe, expect, it } from "vitest";

import { UserRole } from "../auth";

import {
  createUserSchema,
  emailAddressSchema,
  letterOutcomeSchema,
  updateUserRequestSchema,
  updateUserResponseSchema,
  updateUserSchema,
  userSchema,
} from "./index";

const EMAIL = "anna@example.com";
const DOMAIN = "@example.com";
const LONGEST = 320;

const ofLength = (length: number): string => `${"a".repeat(length - DOMAIN.length)}${DOMAIN}`;

const NEW_USER = { email: EMAIL, role: UserRole.ATHLETE };
const USER = {
  id: "cjld2cjxh0000qzrmn831i7rn",
  email: EMAIL,
  name: "Anna",
  role: UserRole.ATHLETE,
  image: null,
  timezone: "UTC",
  emailVerified: null,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

const SCHEMAS = [
  ["a new user", (email: unknown) => createUserSchema.safeParse({ ...NEW_USER, email })],
  ["an update", (email: unknown) => updateUserRequestSchema.safeParse({ email })],
] as const;

const REFUSED = [
  ["malformed", "anna@", "Invalid email"],
  ["empty", "", "Invalid email"],
  ["only spaces", "   ", "Invalid email"],
  ["of 321 characters", ofLength(LONGEST + 1), "String must contain at most 320 character(s)"],
] as const;

describe.each(SCHEMAS)("the address in the request of %s", (_name, parse) => {
  it("loses its capitals and the spaces around it", () => {
    expect(parse("  Anna@Example.COM ").data).toMatchObject({ email: EMAIL });
  });

  it("may have 320 characters", () => {
    expect(parse(ofLength(LONGEST)).success).toBe(true);
  });

  it.each(REFUSED)("is refused at its field when it is %s", (_kind, email, message) => {
    expect(parse(email).error?.issues).toMatchObject([{ path: ["email"], message }]);
  });
});

describe("the address shape", () => {
  it("is the one of a new user", () => {
    expect(emailAddressSchema.parse(" Anna@Example.com ")).toBe(EMAIL);
    expect(createUserSchema.parse(NEW_USER)).toEqual({
      ...NEW_USER,
      name: null,
      timezone: "UTC",
      coachIds: [],
    });
  });

  it("may be left out of an update, and not of a new user", () => {
    expect(updateUserSchema.parse({ name: "Anna" })).toEqual({ name: "Anna" });
    expect(createUserSchema.safeParse({ role: UserRole.ATHLETE }).success).toBe(false);
  });
});

describe("the outcome of a letter", () => {
  it("is SENT or NOT_CONFIRMED and nothing else", () => {
    expect(
      ["SENT", "NOT_CONFIRMED", "NOT_DUE", "FAILED", "", undefined].filter(
        (outcome) => letterOutcomeSchema.safeParse(outcome).success,
      ),
    ).toEqual(["SENT", "NOT_CONFIRMED"]);
  });

  it.each(["NOT_DUE", "SENT", "NOT_CONFIRMED"])(
    "stands in the answer of an update: %s",
    (letter) => {
      expect(updateUserResponseSchema.parse({ ...USER, letter })).toEqual({ ...USER, letter });
    },
  );

  it("is never left out of the answer of an update, and is no part of a user", () => {
    expect(updateUserResponseSchema.safeParse(USER).success).toBe(false);
    expect(updateUserResponseSchema.safeParse({ ...USER, letter: "FAILED" }).success).toBe(false);
    expect(userSchema.parse({ ...USER, letter: "SENT" })).toEqual(USER);
  });
});
