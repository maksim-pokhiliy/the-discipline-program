import { describe, expect, it } from "vitest";

import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import { PAGE_SECTIONS_MAP, PageSlug, type SectionSchemaKey } from "@repo/contracts/cms/pages";

import { UKRAINIAN } from "../locale/__fixtures__/locale-catalog";

import { setupLocalizedPageState } from "./__fixtures__/localized-page-state";
import { insertSectionRows } from "./__fixtures__/localized-section-rows";
import { FULL_SECTION_DATA } from "./__fixtures__/section-data";
import { cmsPagesPublicApi } from "./public";

type PageReader = (locale: LocaleCode) => Promise<{
  servedLocales: Record<string, LocaleCode | null>;
}>;

const READERS: Record<PageSlug, PageReader> = {
  [PageSlug.HOME]: cmsPagesPublicApi.getHomePage,
  [PageSlug.STOREFRONT]: cmsPagesPublicApi.getStorefrontProgramsPage,
  [PageSlug.ABOUT]: cmsPagesPublicApi.getAboutPage,
  [PageSlug.BLOG]: cmsPagesPublicApi.getBlogPage,
  [PageSlug.CONTACT]: cmsPagesPublicApi.getContactPage,
  [PageSlug.FAQ]: cmsPagesPublicApi.getFaqPage,
  [PageSlug.OFFER]: cmsPagesPublicApi.getOfferPage,
  [PageSlug.SITE]: cmsPagesPublicApi.getSitePage,
};

const ARTICLE_SECTIONS: readonly SectionSchemaKey[] = [PAGE_SECTIONS_MAP.blog.related];

const SECTIONS = Object.values(PageSlug).flatMap((slug) =>
  Object.entries(PAGE_SECTIONS_MAP[slug])
    .filter(([, section]) => !ARTICLE_SECTIONS.includes(section))
    .map(([key, section]) => ({ slug, key, section })),
);

describe("the one translated section of a page", () => {
  setupLocalizedPageState(() => Promise.resolve());

  it.each(SECTIONS)("is the only one that says uk: $section", async ({ slug, key, section }) => {
    await insertSectionRows(slug, UKRAINIAN.code, [
      { section, data: FULL_SECTION_DATA[section], isActive: true },
    ]);

    const { servedLocales } = await READERS[slug](UKRAINIAN.code);
    const expected = Object.keys(servedLocales).map((name) => [
      name,
      name === key ? UKRAINIAN.code : DEFAULT_LOCALE_CODE,
    ]);

    expect(Object.keys(servedLocales)).toContain(key);
    expect(servedLocales).toStrictEqual(Object.fromEntries(expected));
  });
});
