import { describe, expect, it } from "vitest";

import { fillCounted, fillWords } from "./words";

const DAYS = {
  one: "{count} день",
  few: "{count} дні",
  many: "{count} днів",
  other: "{count} дня",
} as const;

const HOURS = { one: "{count} hour", other: "{count} hours" } as const;

describe("fillWords", () => {
  it("puts a value in every occurrence of its place", () => {
    expect(
      fillWords("{program}: {amount}. {program} {program}", {
        program: "Base",
        amount: "1,000 UAH",
      }),
    ).toBe("Base: 1,000 UAH. Base Base");
  });

  it.each(["{program}", "{amount}", "$&", "$1", "$$", "$`", "{", "}", "{}", "\\"])(
    "leaves a value that is %s as it was given",
    (value) => {
      expect(
        fillWords("{program} costs {amount}, {program}", { program: value, amount: "5" }),
      ).toBe(`${value} costs 5, ${value}`);
      expect(fillWords("{amount} for {program}", { amount: "5", program: value })).toBe(
        `5 for ${value}`,
      );
    },
  );

  it("does not fill the place that another value brings", () => {
    expect(fillWords("{one} {two}", { one: "{two}", two: "{one}" })).toBe("{two} {one}");
  });

  it("gives a text without places back as it is", () => {
    expect(fillWords("There will be no further charge.", {})).toBe(
      "There will be no further charge.",
    );
  });

  it("leaves a place without a value as it is written", () => {
    const text: string = "{name}, until {date}";

    expect(fillWords(text, { name: "Olha" })).toBe("Olha, until {date}");
  });
});

describe("fillCounted", () => {
  it.each([
    [1, "1 день"],
    [21, "21 день"],
    [2, "2 дні"],
    [22, "22 дні"],
    [24, "24 дні"],
    [72, "72 дні"],
    [5, "5 днів"],
    [11, "11 днів"],
    [12, "12 днів"],
    [48, "48 днів"],
    [128, "128 днів"],
  ])("takes the form of the Ukrainian for %i", (count, words) => {
    expect(fillCounted(DAYS, count, "uk-UA")).toBe(words);
  });

  it.each([
    [1, "1 hour"],
    [0, "0 hours"],
    [2, "2 hours"],
    [21, "21 hours"],
  ])("takes the form of the English for %i", (count, words) => {
    expect(fillCounted(HOURS, count, "en-GB")).toBe(words);
  });

  it("takes the form for the others where the one it needs is missing", () => {
    expect(fillCounted(HOURS, 5, "uk-UA")).toBe("5 hours");
  });

  it("fills the other places beside the count and leaves their values alone", () => {
    const forms = {
      one: "{count} година, {moment}",
      few: "{count} години, {moment}",
      many: "{count} годин, {moment}",
      other: "{count} години, {moment}",
    } as const;

    expect(fillCounted(forms, 48, "uk-UA", { moment: "{count} $&" })).toBe("48 годин, {count} $&");
  });
});
