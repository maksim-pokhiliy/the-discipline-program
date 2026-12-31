import { describe, expect, it } from "vitest";

import { enWords } from "./en";
import { PAGE_SETS } from "./sets";

type Words = string | { readonly [key: string]: Words | undefined };

const PLACE = /\{(\w+)\}/g;
const EDGES = /^\s|\s$/;

const isCounted = (words: Words | undefined): words is { readonly [form: string]: string } =>
  typeof words === "object" && typeof words["other"] === "string";

const placesOf = (text: string): string[] =>
  Array.from(text.matchAll(PLACE), ([, name = ""]) => name).sort();

const textsOf = (words: Words | undefined, key = ""): [key: string, text: string][] => {
  if (words === undefined) {
    return [];
  }

  return typeof words === "string"
    ? [[key, words]]
    : Object.entries(words).flatMap(([name, value]) => textsOf(value, `${key}.${name}`));
};

const countedOf = (words: Words | undefined, key = ""): [key: string, forms: string[]][] => {
  if (words === undefined || typeof words === "string") {
    return [];
  }

  return isCounted(words)
    ? [[key, Object.keys(words).sort()]]
    : Object.entries(words).flatMap(([name, value]) => countedOf(value, `${key}.${name}`));
};

const placesByKey = (words: Words): Map<string, string> =>
  new Map(
    textsOf(words).map(([key, text]) => [
      key.replace(/\.(zero|one|two|few|many|other)$/, ""),
      placesOf(text).join(),
    ]),
  );

describe.each(Object.entries(PAGE_SETS))("the words of the pages in %s", (_code, set) => {
  it("have the places of the English ones in every text", () => {
    const english = placesByKey(enWords);
    const wrong = textsOf(set.words).filter(
      ([key, text]) =>
        placesOf(text).join() !== english.get(key.replace(/\.(zero|one|two|few|many|other)$/, "")),
    );

    expect(wrong).toEqual([]);
  });

  it("have every plural form of the language and no other", () => {
    const { pluralCategories } = new Intl.PluralRules(set.tag).resolvedOptions();
    const forms = [...pluralCategories].sort();
    const counted = countedOf(set.words);

    expect(counted.length).toBeGreaterThan(0);
    expect(counted.filter(([, given]) => given.join() !== forms.join())).toEqual([]);
  });

  it("are never empty and never begin or end with a space", () => {
    expect(textsOf(set.words).filter(([, text]) => text === "" || EDGES.test(text))).toEqual([]);
  });
});
