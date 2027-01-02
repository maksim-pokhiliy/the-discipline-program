import { type RenderedEmail } from "../render";
import { LETTER_SETS } from "../words/sets";

const COMMENT = /<!--.*?-->/gs;
const MSO_ONLY = /<!--\[if mso\]>.*?<!\[endif\]-->/gs;
const TAG = /<[^>]*>/g;
const PLACE = /\{[a-zA-Z]+\}/;
const LETTERS = /\p{L}/gu;
const SHORTEST_PIECE = 6;
const SHORTEST_TEXT = 2;

const ENTITIES: [entity: string, sign: string][] = [
  ["&lt;", "<"],
  ["&gt;", ">"],
  ["&quot;", '"'],
  ["&#x27;", "'"],
  ["&amp;", "&"],
];

const without = (html: string, mark: RegExp): string => html.split(mark).join("");

const plain = (html: string): string =>
  ENTITIES.reduce(
    (words, [entity, sign]) => words.split(entity).join(sign),
    [MSO_ONLY, COMMENT, TAG].reduce(without, html),
  ).trim();

const wordsIn = (html: string, tag: string): string[] =>
  [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>(.*?)</${tag}>`, "gs"))].map(([, words = ""]) =>
    plain(words),
  );

const attributeOf = (html: string, pattern: RegExp): string | null =>
  pattern.exec(html)?.[1] ?? null;

export type ReadLetter = {
  language: string | null;
  subject: string;
  preview: string;
  heading: string[];
  lines: string[];
  links: { href: string; words: string }[];
};

export const readLetter = ({ subject, html }: RenderedEmail): ReadLetter => ({
  language: attributeOf(html, /<html\b[^>]*\blang="([^"]*)"/),
  subject,
  preview: plain(attributeOf(html, /data-skip-in-text="true"[^>]*>(.*?)<(?:div|\/div)/s) ?? ""),
  heading: wordsIn(html, "h1"),
  lines: wordsIn(html, "p"),
  links: [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>(.*?)<\/a>/gs)].map(
    ([, href = "", words = ""]) => ({ href: plain(href), words: plain(words) }),
  ),
});

export const linesOfText = ({ text }: RenderedEmail): string[] =>
  text.split(/\n\n+/).map((line) => line.trim());

export const withoutMarks = (html: string): string => html.split("<!-- -->").join("");

export const textsIn = (words: unknown): string[] => {
  if (typeof words === "string") {
    return [words];
  }

  return typeof words === "object" && words !== null
    ? Object.values(words).flatMap((inner) => textsIn(inner))
    : [];
};

const lengthInLetters = (piece: string): number => piece.match(LETTERS)?.length ?? 0;

const piecesOf = (text: string): string[] => {
  const shortest = PLACE.test(text) ? SHORTEST_PIECE : SHORTEST_TEXT;

  return text
    .split(PLACE)
    .map((piece) => piece.trim())
    .filter((piece) => lengthInLetters(piece) >= shortest);
};

export const textsOfOtherLanguages = (
  { subject, html, text }: RenderedEmail,
  language: string,
): string[] => {
  const own = textsIn(LETTER_SETS[language]?.texts).join("\n");
  const shown = [subject, plain(html), text].join("\n");
  const others = Object.entries(LETTER_SETS)
    .filter(([code]) => code !== language)
    .flatMap(([, { texts }]) => textsIn(texts));
  const foreign = new Set(others.flatMap(piecesOf).filter((piece) => !own.includes(piece)));

  return [...foreign].filter(
    (piece) => shown.includes(piece) || shown.includes(piece.toUpperCase()),
  );
};
