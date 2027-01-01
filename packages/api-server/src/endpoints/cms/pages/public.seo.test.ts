import { describe, expect, it, vi } from "vitest";

import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import { PAGE_SECTIONS_MAP, PageSlug, type PublicPageSlug } from "@repo/contracts/cms/pages";
import { NotFoundError } from "@repo/errors";

import { prisma } from "../../../db/client";
import { FRENCH, GERMAN, UKRAINIAN } from "../locale/__fixtures__/locale-catalog";

import { refusalsOfDisabledAndUnknownLocale } from "./__fixtures__/disabled-locale-refusal";
import { setupLocalizedPageState } from "./__fixtures__/localized-page-state";
import { insertSectionRows } from "./__fixtures__/localized-section-rows";
import { FULL_SECTION_DATA, UNPARSABLE_SECTION_DATA } from "./__fixtures__/section-data";
import { sectionFallbackCases } from "./__fixtures__/section-fallback";
import { updateEnglishSection } from "./__fixtures__/update-english-section";
import { cmsPagesPublicApi } from "./public";

const PUBLIC_PAGES: PublicPageSlug[] = [
  PageSlug.HOME,
  PageSlug.STOREFRONT,
  PageSlug.ABOUT,
  PageSlug.BLOG,
  PageSlug.CONTACT,
  PageSlug.FAQ,
  PageSlug.OFFER,
];

const ABOUT_SEO = PAGE_SECTIONS_MAP.about.seo;
const UK_ABOUT_SEO = { title: "Про тренера у пошуку", description: "Опис для пошуку" };

const seoIn = (slug: PublicPageSlug, language: string) => ({
  title: `${slug} ${language} title`,
  description: `${slug} ${language} description`,
});

describe("cmsPagesPublicApi.getPageSeo", () => {
  setupLocalizedPageState(() =>
    updateEnglishSection(PageSlug.ABOUT, ABOUT_SEO, {
      data: FULL_SECTION_DATA[ABOUT_SEO],
      isActive: true,
    }),
  );

  it.each(PUBLIC_PAGES)("gives the English section of the %s page", async (slug) => {
    expect(await cmsPagesPublicApi.getPageSeo(slug, DEFAULT_LOCALE_CODE)).toEqual(
      FULL_SECTION_DATA[PAGE_SECTIONS_MAP[slug].seo],
    );
  });

  it.each(PUBLIC_PAGES)("gives the section of the %s page in the asked language", async (slug) => {
    for (const page of PUBLIC_PAGES) {
      const section = PAGE_SECTIONS_MAP[page].seo;

      await insertSectionRows(page, FRENCH.code, [
        { section, data: seoIn(page, FRENCH.code), isActive: true },
      ]);
      await insertSectionRows(page, UKRAINIAN.code, [
        { section, data: seoIn(page, UKRAINIAN.code), isActive: true },
      ]);
    }

    expect(await cmsPagesPublicApi.getPageSeo(slug, UKRAINIAN.code)).toEqual(
      seoIn(slug, UKRAINIAN.code),
    );
  });

  it.each(sectionFallbackCases(ABOUT_SEO, UK_ABOUT_SEO, UNPARSABLE_SECTION_DATA))(
    "gives the English section when the uk row is %s",
    async (_label, ukRows) => {
      await insertSectionRows(PageSlug.ABOUT, UKRAINIAN.code, ukRows);

      expect(await cmsPagesPublicApi.getPageSeo(PageSlug.ABOUT, UKRAINIAN.code)).toEqual(
        FULL_SECTION_DATA[ABOUT_SEO],
      );
    },
  );

  it("gives the live uk section while the English one is switched off", async () => {
    await updateEnglishSection(PageSlug.ABOUT, ABOUT_SEO, { isActive: false });
    await insertSectionRows(PageSlug.ABOUT, UKRAINIAN.code, [
      { section: ABOUT_SEO, data: UK_ABOUT_SEO, isActive: true },
    ]);

    expect(await cmsPagesPublicApi.getPageSeo(PageSlug.ABOUT, UKRAINIAN.code)).toEqual(
      UK_ABOUT_SEO,
    );
  });

  it.each([UKRAINIAN.code, DEFAULT_LOCALE_CODE])(
    "gives null in %s when neither section is live, whatever other pages and languages hold",
    async (locale: LocaleCode) => {
      await updateEnglishSection(PageSlug.ABOUT, ABOUT_SEO, { isActive: false });
      await insertSectionRows(PageSlug.ABOUT, UKRAINIAN.code, [
        { section: ABOUT_SEO, data: UK_ABOUT_SEO, isActive: false },
      ]);
      await insertSectionRows(PageSlug.ABOUT, FRENCH.code, [
        { section: ABOUT_SEO, data: seoIn(PageSlug.ABOUT, FRENCH.code), isActive: true },
      ]);

      expect(await cmsPagesPublicApi.getPageSeo(PageSlug.ABOUT, locale)).toBeNull();
    },
  );

  it("refuses a disabled language exactly as an unknown one, before it reads a section", async () => {
    await insertSectionRows(PageSlug.ABOUT, GERMAN.code, [
      { section: ABOUT_SEO, data: seoIn(PageSlug.ABOUT, GERMAN.code), isActive: true },
    ]);

    const sectionQueries = vi.spyOn(prisma.marketingPageSection, "findMany");
    const refusals = await refusalsOfDisabledAndUnknownLocale((locale) =>
      cmsPagesPublicApi.getPageSeo(PageSlug.ABOUT, locale),
    );

    expect(GERMAN.isEnabled).toBe(false);
    expect(refusals.disabled).toMatchObject({ name: NotFoundError.name, statusCode: 404 });
    expect(refusals.disabled).toEqual(refusals.unknown);
    expect(sectionQueries).not.toHaveBeenCalled();
  });

  it.each(PUBLIC_PAGES)("asks for no products, reviews or posts on the %s page", async (slug) => {
    const contentQueries = [
      vi.spyOn(prisma.product, "findMany"),
      vi.spyOn(prisma.marketingReview, "findMany"),
      vi.spyOn(prisma.marketingBlogPost, "findMany"),
    ];

    expect(await cmsPagesPublicApi.getPageSeo(slug, UKRAINIAN.code)).not.toBeNull();
    contentQueries.forEach((query) => {
      expect(query).not.toHaveBeenCalled();
    });
  });
});
