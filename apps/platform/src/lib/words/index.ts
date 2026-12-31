import { type PageSet } from "./words.types";

export const DEFAULT_PAGE_LANGUAGE = "uk";

export const isPageLanguage = (_code: string | null | undefined): boolean => {
  throw new Error("isPageLanguage is not implemented");
};

export const pageSetOf = (_code: string): PageSet => {
  throw new Error("pageSetOf is not implemented");
};
