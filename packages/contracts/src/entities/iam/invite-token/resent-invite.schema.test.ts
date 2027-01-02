import { describe, expect, it } from "vitest";

import { resendInviteResponseSchema } from "./index";

const EXPIRES_AT = new Date("2027-01-03T10:00:00.000Z");

describe("the answer of a repeated invitation", () => {
  it.each(["SENT", "NOT_CONFIRMED"])("tells what became of the letter: %s", (letter) => {
    expect(resendInviteResponseSchema.parse({ expiresAt: EXPIRES_AT, letter })).toEqual({
      expiresAt: EXPIRES_AT,
      letter,
    });
  });

  it.each([{}, { letter: "NOT_DUE" }])("is refused with %o in the place of an outcome", (rest) => {
    expect(resendInviteResponseSchema.safeParse({ expiresAt: EXPIRES_AT, ...rest }).success).toBe(
      false,
    );
  });
});
