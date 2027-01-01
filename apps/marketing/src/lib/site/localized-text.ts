import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";

export type LocalizedText = Readonly<{ text: string; locale: LocaleCode }>;

export const localizedText = (
  stored: string | undefined,
  servedLocale: LocaleCode | null,
  fallback: string,
): LocalizedText =>
  stored === undefined || stored.trim() === "" || servedLocale === null
    ? { text: fallback, locale: DEFAULT_LOCALE_CODE }
    : { text: stored, locale: servedLocale };
