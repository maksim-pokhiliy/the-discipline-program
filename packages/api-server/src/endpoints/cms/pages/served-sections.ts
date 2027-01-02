import { type Prisma } from "@prisma/client";

import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import { type PageSlug, type SectionSchemaKey } from "@repo/contracts/cms/pages";

import { prisma } from "../../../db/client";
import { defaultMonitoring } from "../../../infrastructure/monitoring";

import { parseServedSectionData, type SectionData } from "./page-sections";

type SectionRow = { section: string; locale: string; data: Prisma.JsonValue };

type ServedSection<TKey extends SectionSchemaKey> =
  | { data: SectionData<TKey>; servedLocale: LocaleCode }
  | { data: null; servedLocale: null };

type SectionPicker = <TKey extends SectionSchemaKey>(sectionName: TKey) => ServedSection<TKey>;

const extractSectionDataOrNull = <TKey extends SectionSchemaKey>(
  sections: SectionRow[],
  sectionName: TKey,
): SectionData<TKey> | null => {
  const section = sections.find((s) => s.section === sectionName);

  if (!section) {
    return null;
  }

  const parse = parseServedSectionData(sectionName, section.data);

  if (parse.kind === "invalid") {
    defaultMonitoring.captureException(parse.error, {
      level: "warning",
      tags: { area: "cms.pages.public", section: sectionName, locale: section.locale },
      extra: { rawData: section.data },
    });

    return null;
  }

  return parse.kind === "served" ? parse.data : null;
};

const localeChain = (locale: LocaleCode): LocaleCode[] =>
  locale === DEFAULT_LOCALE_CODE ? [DEFAULT_LOCALE_CODE] : [locale, DEFAULT_LOCALE_CODE];

type SectionFilter = { pageSlug: PageSlug; section?: SectionSchemaKey };

const readPicker = async (filter: SectionFilter, locale: LocaleCode): Promise<SectionPicker> => {
  const chain = localeChain(locale);
  const rows = await prisma.marketingPageSection.findMany({
    where: { ...filter, isActive: true, locale: { in: chain } },
    select: { section: true, locale: true, data: true },
  });
  const rowsByLocale = chain.map((code) => ({
    code,
    localeRows: rows.filter((row) => row.locale === code),
  }));

  return (sectionName) => {
    for (const { code, localeRows } of rowsByLocale) {
      const data = extractSectionDataOrNull(localeRows, sectionName);

      if (data !== null) {
        return { data, servedLocale: code };
      }
    }

    return { data: null, servedLocale: null };
  };
};

export const readServedSections = (
  pageSlug: PageSlug,
  locale: LocaleCode,
): Promise<SectionPicker> => readPicker({ pageSlug }, locale);

export const readServedSection = async <TKey extends SectionSchemaKey>(
  pageSlug: PageSlug,
  section: TKey,
  locale: LocaleCode,
): Promise<ServedSection<TKey>> => {
  const pick = await readPicker({ pageSlug, section }, locale);

  return pick(section);
};
