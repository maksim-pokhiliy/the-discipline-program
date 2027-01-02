import { type LocaleCode, type PublicLocale } from "@repo/contracts/cms/locale";

import { prisma } from "../../../db/client";
import { mapToPublicLocale } from "../../../mappers/cms";

import { LOCALE_ORDER } from "./locale-access";

export type LocalePreviewCatalog = Readonly<{
  languages: PublicLocale[];
  previewed: PublicLocale | null;
}>;

export const cmsLocalePublicApi = {
  getEnabledLocales: async (): Promise<PublicLocale[]> => {
    const locales = await prisma.marketingLocale.findMany({
      where: { isEnabled: true },
      orderBy: LOCALE_ORDER,
      select: { code: true, name: true },
    });

    return locales.map(mapToPublicLocale);
  },
};

export const cmsLocalePreviewApi = {
  getCatalog: async (code: LocaleCode): Promise<LocalePreviewCatalog> => {
    const locales = await prisma.marketingLocale.findMany({
      where: { OR: [{ isEnabled: true }, { code }] },
      orderBy: LOCALE_ORDER,
      select: { code: true, name: true, isEnabled: true },
    });
    const previewed = locales.find(({ isEnabled }) => !isEnabled);

    return {
      languages: locales.map(mapToPublicLocale),
      previewed: previewed === undefined ? null : mapToPublicLocale(previewed),
    };
  },
};
