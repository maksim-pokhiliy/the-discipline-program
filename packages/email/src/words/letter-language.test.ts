import { describe, expect, it } from "vitest";

import { letterLanguageOf } from "..";

describe("the language that a letter can have", () => {
  it.each([
    ["uk", "uk"],
    ["en", "en"],
    [null, "en"],
    [undefined, "en"],
    ["", "en"],
    ["pl", "en"],
    ["UK", "en"],
    ["constructor", "en"],
  ])("for %j is %s", (language, expected) => {
    expect(letterLanguageOf(language)).toBe(expected);
  });
});
