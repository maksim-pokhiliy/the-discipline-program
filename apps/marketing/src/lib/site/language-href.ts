import { type LocaleCode } from "@repo/contracts/cms/locale";

export type LanguageHrefInput = {
  pathname: string;
  search: string;
  from: LocaleCode;
  to: LocaleCode;
};

export const languageHref = (_input: LanguageHrefInput): string => {
  throw new Error("languageHref is not implemented");
};
