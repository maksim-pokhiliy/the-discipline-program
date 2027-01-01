import { type PrismaClient } from "@prisma/client";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";

import {
  type ChromeSeedSnapshot,
  type SectionAddress,
  type StoredSection,
} from "./site-chrome-seed-plan";
import { SEED_LANGUAGE, SEED_SECTIONS } from "./site-chrome-seed-words";

const LANGUAGE_SELECT = { code: true, name: true, isEnabled: true } as const;

const SECTION_SELECT = {
  pageSlug: true,
  section: true,
  locale: true,
  data: true,
  isActive: true,
  updatedAt: true,
} as const;

export const readChromeSeedSnapshot = async (client: PrismaClient): Promise<ChromeSeedSnapshot> => {
  const [language, sections] = await Promise.all([
    client.marketingLocale.findUnique({
      where: { code: SEED_LANGUAGE.code },
      select: LANGUAGE_SELECT,
    }),
    client.marketingPageSection.findMany({
      where: {
        locale: { in: [DEFAULT_LOCALE_CODE, SEED_LANGUAGE.code] },
        OR: SEED_SECTIONS.map(({ pageSlug, section }) => ({ pageSlug, section })),
      },
      select: SECTION_SELECT,
    }),
  ]);

  return { language, sections };
};

export const readStoredSection = (
  client: PrismaClient,
  address: SectionAddress,
): Promise<StoredSection | null> =>
  client.marketingPageSection.findUnique({
    where: { pageSlug_section_locale: address },
    select: SECTION_SELECT,
  });
