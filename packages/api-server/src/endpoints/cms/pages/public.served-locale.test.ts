import { describe, expect, it } from "vitest";
import { type z } from "zod";

import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import {
  getAboutPageResponseSchema,
  getBlogPageResponseSchema,
  getContactPageResponseSchema,
  getFaqPageResponseSchema,
  getHomePageResponseSchema,
  getOfferPageResponseSchema,
  getSitePageResponseSchema,
  getStorefrontProgramsPageResponseSchema,
  PAGE_SECTIONS_MAP,
  PageSlug,
  type SectionSchemaKey,
} from "@repo/contracts/cms/pages";

import { UKRAINIAN } from "../locale/__fixtures__/locale-catalog";

import { setupLocalizedPageState } from "./__fixtures__/localized-page-state";
import { insertSectionRows } from "./__fixtures__/localized-section-rows";
import {
  FULL_SECTION_DATA,
  UK_ABOUT_HERO,
  UNPARSABLE_SECTION_DATA,
} from "./__fixtures__/section-data";
import { sectionFallbackCases } from "./__fixtures__/section-fallback";
import { updateEnglishSection } from "./__fixtures__/update-english-section";
import { cmsPagesPublicApi } from "./public";

type Marks = Record<string, LocaleCode | null>;

type MarkedPage = {
  slug: PageSlug;
  read: (locale: LocaleCode) => Promise<{ servedLocales: Marks }>;
  schema: z.ZodType<{ servedLocales: Marks }, z.ZodTypeDef, unknown>;
  keys: readonly string[];
  translated: SectionSchemaKey;
};

const ABOUT = PAGE_SECTIONS_MAP.about;

const MARKED_PAGES: MarkedPage[] = [
  {
    slug: PageSlug.HOME,
    read: cmsPagesPublicApi.getHomePage,
    schema: getHomePageResponseSchema,
    keys: ["hero", "whyChoose", "storefront", "reviews", "contact", "seo"],
    translated: PAGE_SECTIONS_MAP.home.hero,
  },
  {
    slug: PageSlug.STOREFRONT,
    read: cmsPagesPublicApi.getStorefrontProgramsPage,
    schema: getStorefrontProgramsPageResponseSchema,
    keys: ["hero", "grid", "cta", "seo"],
    translated: PAGE_SECTIONS_MAP.storefront.hero,
  },
  {
    slug: PageSlug.ABOUT,
    read: cmsPagesPublicApi.getAboutPage,
    schema: getAboutPageResponseSchema,
    keys: ["hero", "journey", "credentials", "personal", "cta", "seo"],
    translated: PAGE_SECTIONS_MAP.about.hero,
  },
  {
    slug: PageSlug.BLOG,
    read: cmsPagesPublicApi.getBlogPage,
    schema: getBlogPageResponseSchema,
    keys: ["hero", "grid", "seo"],
    translated: PAGE_SECTIONS_MAP.blog.hero,
  },
  {
    slug: PageSlug.CONTACT,
    read: cmsPagesPublicApi.getContactPage,
    schema: getContactPageResponseSchema,
    keys: ["hero", "form", "seo"],
    translated: PAGE_SECTIONS_MAP.contact.hero,
  },
  {
    slug: PageSlug.FAQ,
    read: cmsPagesPublicApi.getFaqPage,
    schema: getFaqPageResponseSchema,
    keys: ["hero", "content", "cta", "seo"],
    translated: PAGE_SECTIONS_MAP.faq.hero,
  },
  {
    slug: PageSlug.OFFER,
    read: cmsPagesPublicApi.getOfferPage,
    schema: getOfferPageResponseSchema,
    keys: ["hero", "requisites", "terms", "seo"],
    translated: PAGE_SECTIONS_MAP.offer.hero,
  },
  {
    slug: PageSlug.SITE,
    read: cmsPagesPublicApi.getSitePage,
    schema: getSitePageResponseSchema,
    keys: ["navigation", "footer", "leadForm", "errors"],
    translated: PAGE_SECTIONS_MAP.site.navigation,
  },
];

const marksOf = (keys: readonly string[], locale: LocaleCode): Marks =>
  Object.fromEntries(keys.map((key) => [key, locale]));

describe("the language a section was served in", () => {
  setupLocalizedPageState(() =>
    updateEnglishSection(PageSlug.ABOUT, ABOUT.hero, {
      data: FULL_SECTION_DATA[ABOUT.hero],
      isActive: true,
    }),
  );

  it.each(MARKED_PAGES)(
    "says en for every section of the $slug page in English, and the response schema keeps it",
    async ({ read, schema, keys }) => {
      const page = await read(DEFAULT_LOCALE_CODE);

      expect(page.servedLocales).toStrictEqual(marksOf(keys, DEFAULT_LOCALE_CODE));
      expect(schema.parse(page).servedLocales).toStrictEqual(page.servedLocales);
    },
  );

  it.each(MARKED_PAGES)(
    "says uk for the one translated section of the $slug page and en for the rest",
    async ({ slug, read, keys, translated }) => {
      const key = translated.split(":")[1] ?? "";

      await insertSectionRows(slug, UKRAINIAN.code, [
        { section: translated, data: FULL_SECTION_DATA[translated], isActive: true },
      ]);

      expect((await read(UKRAINIAN.code)).servedLocales).toStrictEqual({
        ...marksOf(keys, DEFAULT_LOCALE_CODE),
        [key]: UKRAINIAN.code,
      });
    },
  );

  it.each(sectionFallbackCases(ABOUT.hero, UK_ABOUT_HERO, UNPARSABLE_SECTION_DATA))(
    "says en for a section whose uk row is %s",
    async (_label, ukRows) => {
      await insertSectionRows(PageSlug.ABOUT, UKRAINIAN.code, ukRows);

      const page = await cmsPagesPublicApi.getAboutPage(UKRAINIAN.code);

      expect(page.servedLocales.hero).toBe(DEFAULT_LOCALE_CODE);
      expect(page.hero).toEqual(FULL_SECTION_DATA[ABOUT.hero]);
    },
  );

  it("says uk for a live translation whose English section is switched off", async () => {
    await updateEnglishSection(PageSlug.ABOUT, ABOUT.hero, { isActive: false });
    await insertSectionRows(PageSlug.ABOUT, UKRAINIAN.code, [
      { section: ABOUT.hero, data: UK_ABOUT_HERO, isActive: true },
    ]);

    expect((await cmsPagesPublicApi.getAboutPage(UKRAINIAN.code)).servedLocales.hero).toBe(
      UKRAINIAN.code,
    );
  });

  it("says null for a section with no data, beside sections that have it", async () => {
    await updateEnglishSection(PageSlug.ABOUT, ABOUT.hero, { data: {} });

    const page = await cmsPagesPublicApi.getAboutPage(UKRAINIAN.code);

    expect(page.servedLocales).toStrictEqual({
      ...marksOf(["hero", "journey", "credentials", "personal", "cta", "seo"], DEFAULT_LOCALE_CODE),
      hero: null,
    });
    expect(page.hero).toBeNull();
  });
});
