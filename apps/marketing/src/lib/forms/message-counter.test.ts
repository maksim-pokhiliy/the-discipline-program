import { describe, expect, it } from "vitest";

import { messageCounter } from "@app/lib/forms";

const NO_BREAK_SPACE = "\u00a0";

describe("messageCounter", () => {
  it.each([0, 1, 1_799])("is absent at %d characters", (length) => {
    expect(messageCounter(length, "uk")).toBeUndefined();
    expect(messageCounter(length, "en")).toBeUndefined();
  });

  it.each([
    { length: 1_800, english: "1,800 / 2,000", ukrainian: "1_800 / 2_000" },
    { length: 1_950, english: "1,950 / 2,000", ukrainian: "1_950 / 2_000" },
    { length: 2_000, english: "2,000 / 2,000", ukrainian: "2_000 / 2_000" },
  ])("groups $length for the language of the page", ({ length, english, ukrainian }) => {
    expect(messageCounter(length, "en")).toBe(english);
    expect(messageCounter(length, "uk")).toBe(ukrainian.replaceAll("_", NO_BREAK_SPACE));
  });
});
