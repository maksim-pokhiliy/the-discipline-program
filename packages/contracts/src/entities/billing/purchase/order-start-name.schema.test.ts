import { describe, expect, it } from "vitest";

import { startOrderRequestSchema } from "./order-api.schema";

const PRICE_ID = "cjld2cjxh0000qzrmn831i7rn";

const refusedFieldsOf = (overrides: Record<string, unknown>): string[] => {
  const { error } = startOrderRequestSchema.safeParse({
    priceId: PRICE_ID,
    autoRenew: false,
    name: "Anna",
    email: "anna@example.com",
    locale: "uk",
    ...overrides,
  });

  return [...new Set(error?.issues.map(({ path }) => path.join(".")) ?? [])];
};

const charactersOf = (first: number, last: number): string[] =>
  Array.from({ length: last - first + 1 }, (_, place) => String.fromCodePoint(first + place));

const nameWith = (character: string) => ({ name: `Anna${character}Test` });

describe("the name of a start", () => {
  it.each([
    ["a control character", [...charactersOf(0x00, 0x1f), ...charactersOf(0x7f, 0x9f)]],
    ["a lone surrogate", ["\uD83D", "\uDE00", "\uDE00\uD83D"]],
    [
      "a character that changes the direction",
      [...charactersOf(0x202a, 0x202e), ...charactersOf(0x2066, 0x2069)],
    ],
  ])("is refused with %s in the middle", (_name, characters) => {
    const taken = characters.filter(
      (character) => refusedFieldsOf(nameWith(character)).join() !== "name",
    );

    expect(taken).toEqual([]);
  });

  it.each([
    ["dots", "..."],
    ["hyphens and a space", "- -"],
    ["a joiner", "\u200D"],
    ["an emoji", "\u{1F600}"],
    ["an accent of its own", "\u0301"],
  ])("is refused without a letter and without a digit: %s", (_name, name) => {
    expect(refusedFieldsOf({ name })).toEqual(["name"]);
  });

  it.each([
    ["Ukrainian with an apostrophe", "Мар\u2019яна Об\u02BCєднана-Тест"],
    ["with accents of its own", "Zoe\u0308 Test"],
    ["Persian with a non-joiner", "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645"],
    ["Sinhala with a joiner", "\u0DC1\u0DCA\u200D\u0DBB\u0DD3"],
    ["with a joined emoji", "Anna \u{1F469}\u200D\u{1F680}"],
    ["with a mark of the direction", "Anna\u200E\u200F"],
    ["with a no-break space", "Anna\u00A0Test"],
    ["of digits", "42"],
    ["of one letter", "Я"],
    ["of digits of another script", "\u0664\u0662"],
    ["in Chinese", "\u6D4B\u8BD5"],
  ])("is taken as it is: %s", (_name, name) => {
    expect(refusedFieldsOf({ name })).toEqual([]);
  });
});

describe("the id of the price of a start", () => {
  it.each([
    ["a capital letter", "cjld2cjxh0000qzrmn831i7rN"],
    ["a NUL", "cjld2cjxh0000qzrmn\u0000831i7rn"],
    ["a lone surrogate", "cjld2cjxh0000qzrmn\uD83D831i7rn"],
    ["a letter of another script", "cjld2cjxh0000qzrmn831i7r\u0441"],
    ["a sign", "cjld2cjxh0000qzrmn_831i7rn"],
    ["a line break at the end", `${PRICE_ID}\n`],
  ])("is refused with %s", (_name, priceId) => {
    expect(refusedFieldsOf({ priceId })).toEqual(["priceId"]);
    expect(refusedFieldsOf({ priceId: PRICE_ID })).toEqual([]);
  });
});
