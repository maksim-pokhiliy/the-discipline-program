import { describe, expect, it } from "vitest";

import { redactPii } from "./logger";

const REDACTED = "[REDACTED]";

describe("redactPii on the secrets of a card payment", () => {
  it.each(["cardToken", "merchantToken", "X-Token", "x-token"])(
    "hides %s at the top, in an object and in a list",
    (key) => {
      const secret = { [key]: "synthetic-value" };
      const hidden = { [key]: REDACTED };

      expect(redactPii(secret)).toEqual(hidden);
      expect(redactPii({ request: { headers: secret } })).toEqual({
        request: { headers: hidden },
      });
      expect(redactPii({ cards: [{ stored: secret }] })).toEqual({
        cards: [{ stored: hidden }],
      });
    },
  );

  it("leaves cardBrand alone beside a card token", () => {
    expect(redactPii({ cardToken: "synthetic-value", cardBrand: "visa" })).toEqual({
      cardToken: REDACTED,
      cardBrand: "visa",
    });
  });
});
