import { type Prisma } from "@prisma/client";

import { UKRAINIAN } from "../endpoints/cms/locale/__fixtures__/locale-catalog";
import {
  seedProductTranslation,
  TRANSLATION_WORDS,
} from "../endpoints/cms/product/__fixtures__/translations";

import { cleanupRaw } from "./helpers";
import { listEmailsOf } from "./owed-email-fixtures";
import { type PurchaseStand } from "./purchase-stand";

export const UKRAINIAN_TITLE = TRANSLATION_WORDS.title;

const openedCodes: string[] = [];

export const openSiteLanguage = async (
  overrides: Partial<Prisma.MarketingLocaleUncheckedCreateInput> = {},
): Promise<void> => {
  const { code } = await cleanupRaw.marketingLocale.create({
    data: { ...UKRAINIAN, ...overrides },
  });

  openedCodes.push(code);
};

export const closeSiteLanguages = async (): Promise<void> => {
  const ofOpened = { in: openedCodes.splice(0) };

  await cleanupRaw.productTranslation.deleteMany({ where: { locale: ofOpened } });
  await cleanupRaw.marketingLocale.deleteMany({ where: { code: ofOpened } });
};

export const translateProgram = async (
  { onSale }: Pick<PurchaseStand, "onSale">,
  overrides: Partial<Prisma.ProductTranslationUncheckedCreateInput> = {},
): Promise<void> => {
  await seedProductTranslation(onSale.product.id, overrides);
};

export const setLanguage = async (userId: string, locale: string | null): Promise<void> => {
  await cleanupRaw.user.update({ where: { id: userId }, data: { locale } });
};

export const readLanguageOf = async (userId: string): Promise<string | null> => {
  const { locale } = await cleanupRaw.user.findUniqueOrThrow({ where: { id: userId } });

  return locale;
};

type LetterRow = { kind: string; locale: string | null; title: unknown };

export const listLetterRows = async (userId: string): Promise<LetterRow[]> =>
  (await listEmailsOf(userId)).map(({ kind, locale, facts }) => ({
    kind,
    locale,
    title:
      typeof facts === "object" && facts !== null && "productTitle" in facts
        ? facts.productTitle
        : null,
  }));
