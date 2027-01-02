import { en, type LetterSet } from "./en";
import { LETTER_SETS } from "./sets";

const FALLBACK_LANGUAGE = "en";

export const letterLanguageOf = (language: string | null | undefined): string =>
  typeof language === "string" && Object.hasOwn(LETTER_SETS, language)
    ? language
    : FALLBACK_LANGUAGE;

export const letterSetOf = (language: string | null | undefined): LetterSet =>
  LETTER_SETS[letterLanguageOf(language)] ?? en;
