import { notFound } from "next/navigation";

import { DEFAULT_LOCALE_CODE, type LocaleCode, localeCodeSchema } from "@repo/contracts/cms/locale";

import { readLanguageCatalog } from "./language-catalog";

const enabledLocaleOf = async (segment: string): Promise<LocaleCode | null> => {
  const parsed = localeCodeSchema.safeParse(segment);

  if (!parsed.success || parsed.data === DEFAULT_LOCALE_CODE) {
    return null;
  }

  const { languages } = await readLanguageCatalog();

  return languages.some(({ code }) => code === parsed.data) ? parsed.data : null;
};

export const resolvePageLocale = async (segment: string): Promise<LocaleCode> => {
  try {
    return (await enabledLocaleOf(segment)) ?? DEFAULT_LOCALE_CODE;
  } catch {
    return DEFAULT_LOCALE_CODE;
  }
};

export const requirePageLocale = async (segment: string): Promise<LocaleCode> =>
  (await enabledLocaleOf(segment)) ?? notFound();
