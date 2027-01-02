import { type LocaleCode } from "@repo/contracts/cms/locale";

import { langAttribute } from "./lang-attribute";

export const sectionLang = (
  servedLocale: LocaleCode | null,
  page: LocaleCode,
): LocaleCode | undefined =>
  servedLocale === null ? undefined : langAttribute(servedLocale, page);
