import { en } from "@app/lib/words/en";
import { uk } from "@app/lib/words/uk";
import { type PageSet } from "@app/lib/words/words.types";

const NAMED_BY = ["aria-label", "title", "alt", "placeholder", "aria-description"];
const NOT_SHOWN = "style, script";
const TOAST_REGION_NAME = "Notifications alt+T";
const PLACE = /\{\w+\}/;
const NOT_LETTERS_AT_ENDS = /^[^\p{L}]+|[^\p{L}]+$/gu;
const SHORTEST_WORD = 4;
const SPACES = /\s+/g;
const SPECIAL = /[.*+?^${}()|[\]\\]/g;
const SAME_IN_EVERY_LANGUAGE = ["The Discipline Program", "Email", "email"];

const PAIRS = {
  en: { own: en, other: uk, otherLetters: /\p{Script=Cyrillic}{2,}/gu },
  uk: { own: uk, other: en, otherLetters: /\p{Script=Latin}{2,}/gu },
};

const ownTextOf = (element: Element): string =>
  Array.from(element.childNodes)
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? "")
    .join("");

export const shownIn = (root: Element): string[] =>
  [root, ...root.querySelectorAll("*")]
    .filter((element) => !element.matches(NOT_SHOWN))
    .flatMap((element) => [
      ownTextOf(element),
      ...NAMED_BY.map((name) => element.getAttribute(name) ?? ""),
    ])
    .map((text) => text.replace(SPACES, " ").trim())
    .filter((text) => text !== "");

type Words = string | { readonly [key: string]: Words | undefined };

const textsOf = (words: Words | undefined): string[] => {
  if (words === undefined) {
    return [];
  }

  return typeof words === "string" ? [words] : Object.values(words).flatMap(textsOf);
};

const piecesOf = ({ words }: PageSet): string[] =>
  textsOf(words)
    .flatMap((text) => text.split(PLACE))
    .map((piece) => piece.replace(NOT_LETTERS_AT_ENDS, ""))
    .filter((piece) => piece.length >= SHORTEST_WORD);

const holds = (text: string, piece: string): boolean =>
  new RegExp(`(?<!\\p{L})${piece.replace(SPECIAL, "\\$&")}(?!\\p{L})`, "u").test(text);

export const textsOfOtherLanguage = (
  shown: readonly string[],
  own: PageSet,
  other: PageSet,
): string[] => {
  const ownTexts = textsOf(own.words);
  const foreign = new Set(
    piecesOf(other).filter((piece) => !ownTexts.some((text) => holds(text, piece))),
  );

  return [...foreign].filter((piece) => shown.some((text) => holds(text, piece)));
};

const lettersOfOtherLanguage = (
  shown: readonly string[],
  letters: RegExp,
  allowed: readonly string[],
): string[] =>
  shown.flatMap(
    (text) => allowed.reduce((rest, word) => rest.replaceAll(word, " "), text).match(letters) ?? [],
  );

export const strangersOn = (
  root: Element,
  language: keyof typeof PAIRS,
  given: readonly string[] = [],
): string[] => {
  const { own, other, otherLetters } = PAIRS[language];
  const shown = shownIn(root).filter((text) => text !== TOAST_REGION_NAME);

  return [
    ...textsOfOtherLanguage(shown, own, other),
    ...lettersOfOtherLanguage(shown, otherLetters, [
      ...given,
      ...SAME_IN_EVERY_LANGUAGE,
      other.name,
    ]),
  ];
};
