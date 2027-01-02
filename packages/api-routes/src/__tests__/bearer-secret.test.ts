import { describe, expect, it } from "vitest";

import { isBearerAuthorized } from "../index";

const SECRET = "synthetic-shared-secret-0123456789";
const SAME_LENGTH = "synthetic-shared-secret-0123456780";

type Refusal = [name: string, header: string | null, secret: string | undefined];

const REFUSALS: Refusal[] = [
  ["no header", null, SECRET],
  ["an empty header", "", SECRET],
  ["the secret without a scheme", SECRET, SECRET],
  ["the scheme Basic", `Basic ${SECRET}`, SECRET],
  ["the scheme in small letters", `bearer ${SECRET}`, SECRET],
  ["a colon in place of the space", `Bearer:${SECRET}`, SECRET],
  ["a second space before the secret", `Bearer  ${SECRET}`, SECRET],
  ["a wrong value of the same length", `Bearer ${SAME_LENGTH}`, SECRET],
  ["a shorter value", `Bearer ${SECRET.slice(0, -1)}`, SECRET],
  ["a longer value", `Bearer ${SECRET}0`, SECRET],
  ["an empty bearer", "Bearer ", SECRET],
  ["an empty bearer where the secret is empty", "Bearer ", ""],
  ["a bearer where the secret is empty", `Bearer ${SECRET}`, ""],
  ["a bearer where no secret is set", `Bearer ${SECRET}`, undefined],
  ["an empty bearer where no secret is set", "Bearer ", undefined],
  ["the word undefined where no secret is set", "Bearer undefined", undefined],
  ["no header where no secret is set", null, undefined],
];

describe("the check of a shared secret", () => {
  it("lets the secret through as a bearer", () => {
    expect(SAME_LENGTH).toHaveLength(SECRET.length);
    expect(isBearerAuthorized(`Bearer ${SECRET}`, SECRET)).toBe(true);
  });

  it.each(REFUSALS)("refuses %s", (_name, header, secret) => {
    expect(isBearerAuthorized(header, secret)).toBe(false);
  });
});
