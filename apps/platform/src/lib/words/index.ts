import { PAGE_SETS } from "./sets";
import { uk } from "./uk";
import { type PageSet } from "./words.types";

export const DEFAULT_PAGE_LANGUAGE = "uk";

export const isPageLanguage = (code: string | null | undefined): boolean =>
  typeof code === "string" && Object.hasOwn(PAGE_SETS, code);

export const pageSetOf = (code: string): PageSet =>
  PAGE_SETS[isPageLanguage(code) ? code : DEFAULT_PAGE_LANGUAGE] ?? uk;

export const listPageLanguages = (): { code: string; name: string }[] =>
  Object.entries(PAGE_SETS).map(([code, { name }]) => ({ code, name }));
