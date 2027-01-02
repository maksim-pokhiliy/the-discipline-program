import { type LocaleCode, type PublicLocale } from "@repo/contracts/cms/locale";

import { prisma } from "../../../db/client";
import { mapToPublicLocale } from "../../../mappers/cms";
import { notImplemented } from "../../../utils";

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
  getCatalog: async (_code: LocaleCode): Promise<LocalePreviewCatalog> =>
    notImplemented("cmsLocalePreviewApi.getCatalog"),
};
