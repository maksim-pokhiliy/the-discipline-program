import { describe, expect, it } from "vitest";

import { textsIn } from "../test/letter-reading";

import { LETTER_SETS } from "./sets";

const FORMS = ["zero", "one", "two", "few", "many", "other"];

const placesOf = (text: string): string[] =>
  [...text.matchAll(/\{([^}]*)\}/g)].map(([, name = ""]) => name);

const isCounted = (words: object): boolean => "other" in words;

type Entry = { path: string; words: unknown };

const entriesOf = (words: unknown, path = ""): Entry[] => {
  if (typeof words !== "object" || words === null || isCounted(words)) {
    return [{ path, words }];
  }

  return Object.entries(words).flatMap(([key, inner]) => entriesOf(inner, `${path}.${key}`));
};

const shapeOf = (words: unknown): Record<string, string[][]> =>
  Object.fromEntries(
    entriesOf(words).map(({ path, words: inner }) => [
      path,
      [...new Set(textsIn(inner).map((text) => placesOf(text).sort().join()))].map((places) => [
        places,
      ]),
    ]),
  );

const english = LETTER_SETS["en"];

describe.each(Object.entries(LETTER_SETS))("the set of words %s", (_code, { format, texts }) => {
  it("has the keys of the English one, each with the places of the English text", () => {
    expect(shapeOf(texts)).toEqual(shapeOf(english?.texts));
  });

  it("has for each counted text exactly the forms that its language counts by", () => {
    const { pluralCategories } = new Intl.PluralRules(format.tag).resolvedOptions();
    const counted = entriesOf(texts).filter(
      ({ words }) => typeof words === "object" && words !== null,
    );
    const formsOf = (words: unknown): string[] =>
      FORMS.filter((form) => Object.keys(words ?? {}).includes(form));

    expect(counted.length).toBeGreaterThan(0);

    for (const { words } of counted) {
      expect(formsOf(words)).toEqual(
        FORMS.filter((form) => pluralCategories.some((category) => category === form)),
      );
    }
  });

  it("has no empty text and none that starts or ends with a space", () => {
    expect(textsIn(texts).filter((text) => text === "" || text !== text.trim())).toEqual([]);
  });
});
