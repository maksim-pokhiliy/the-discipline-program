import { describe, expect, it } from "vitest";

import { requestPasswordResetRequestSchema } from "./password-reset-api.schema";

const EMAIL = "buyer@example.test";

describe("the request of a new password", () => {
  it("keeps the language it names", () => {
    expect(requestPasswordResetRequestSchema.parse({ email: EMAIL, language: "uk" })).toEqual({
      email: EMAIL,
      language: "uk",
    });
  });

  it("goes through without a language", () => {
    expect(requestPasswordResetRequestSchema.parse({ email: EMAIL })).toEqual({ email: EMAIL });
  });

  it.each([
    ["an empty one", ""],
    ["one in capitals", "UK"],
    ["one with a region", "en-GB"],
    ["a word that the site keeps for a path", "faq"],
    ["a number", 7],
    ["null", null],
    ["a list", ["uk"]],
  ])("goes through and has no language when it names %s", (_name, language) => {
    const parsed = requestPasswordResetRequestSchema.parse({ email: EMAIL, language });

    expect(parsed.email).toBe(EMAIL);
    expect(parsed.language).toBeUndefined();
  });

  it.each([
    ["without a language", {}],
    ["with one", { language: "uk" }],
  ])("is refused for a malformed address %s", (_name, language) => {
    const { success } = requestPasswordResetRequestSchema.safeParse({
      email: "not-an-address",
      ...language,
    });

    expect(success).toBe(false);
  });
});
