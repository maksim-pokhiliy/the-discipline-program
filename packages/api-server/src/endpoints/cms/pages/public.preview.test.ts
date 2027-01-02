import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import { PAGE_SECTIONS_MAP, PageSlug, type SectionSchemaKey } from "@repo/contracts/cms/pages";
import { NotFoundError } from "@repo/errors";

import { prisma } from "../../../db/client";
import { cleanupRaw } from "../../../test/helpers";
import { GERMAN, UNKNOWN_LOCALE_CODE } from "../locale/__fixtures__/locale-catalog";
import { watchLocaleQueries } from "../locale/__fixtures__/locale-queries";

import { setupLocalizedPageState } from "./__fixtures__/localized-page-state";
import { insertSectionRows } from "./__fixtures__/localized-section-rows";
import { FULL_SECTION_DATA } from "./__fixtures__/section-data";
import { cmsPagesPreviewApi, cmsPagesPublicApi } from "./public";

type PagesApi = typeof cmsPagesPublicApi;

type Reader = {
  name: keyof PagesApi;
  slug: PageSlug;
  section: SectionSchemaKey;
  data: Record<string, string>;
  read: (api: PagesApi, locale: LocaleCode) => Promise<unknown>;
};

const MAP = PAGE_SECTIONS_MAP;
const GERMAN_TEXT = "Ein Text auf Deutsch";
const HEADED = { title: GERMAN_TEXT };

const READERS: Reader[] = [
  {
    name: "getHomePage",
    slug: PageSlug.HOME,
    section: MAP.home.hero,
    data: HEADED,
    read: (api, locale) => api.getHomePage(locale),
  },
  {
    name: "getStorefrontProgramsPage",
    slug: PageSlug.STOREFRONT,
    section: MAP.storefront.hero,
    data: HEADED,
    read: (api, locale) => api.getStorefrontProgramsPage(locale),
  },
  {
    name: "getAboutPage",
    slug: PageSlug.ABOUT,
    section: MAP.about.hero,
    data: HEADED,
    read: (api, locale) => api.getAboutPage(locale),
  },
  {
    name: "getBlogPage",
    slug: PageSlug.BLOG,
    section: MAP.blog.hero,
    data: HEADED,
    read: (api, locale) => api.getBlogPage(locale),
  },
  {
    name: "getContactPage",
    slug: PageSlug.CONTACT,
    section: MAP.contact.hero,
    data: HEADED,
    read: (api, locale) => api.getContactPage(locale),
  },
  {
    name: "getFaqPage",
    slug: PageSlug.FAQ,
    section: MAP.faq.hero,
    data: HEADED,
    read: (api, locale) => api.getFaqPage(locale),
  },
  {
    name: "getOfferPage",
    slug: PageSlug.OFFER,
    section: MAP.offer.hero,
    data: HEADED,
    read: (api, locale) => api.getOfferPage(locale),
  },
  {
    name: "getSitePage",
    slug: PageSlug.SITE,
    section: MAP.site.footer,
    data: { tagline: GERMAN_TEXT },
    read: (api, locale) => api.getSitePage(locale),
  },
  {
    name: "getPageSeo",
    slug: PageSlug.ABOUT,
    section: MAP.about.seo,
    data: { title: GERMAN_TEXT, description: GERMAN_TEXT },
    read: (api, locale) => api.getPageSeo(PageSlug.ABOUT, locale),
  },
];

const setGermanEnabled = async (isEnabled: boolean): Promise<void> => {
  await cleanupRaw.marketingLocale.update({ where: { code: GERMAN.code }, data: { isEnabled } });
};

const watchPageQueries = (): (() => number) => {
  const sections = vi.spyOn(prisma.marketingPageSection, "findMany");
  const products = vi.spyOn(prisma.product, "findMany");
  const reviews = vi.spyOn(prisma.marketingReview, "findMany");
  const posts = vi.spyOn(prisma.marketingBlogPost, "findMany");

  return () =>
    sections.mock.calls.length +
    products.mock.calls.length +
    reviews.mock.calls.length +
    posts.mock.calls.length;
};

describe("the readers of a preview", () => {
  setupLocalizedPageState(() => Promise.resolve());

  afterEach(async () => {
    await setGermanEnabled(GERMAN.isEnabled);
  });

  it.each(READERS)(
    "serve a language that is off as the public ones serve it once it is on: $name",
    async ({ slug, section, data, read }) => {
      await insertSectionRows(slug, GERMAN.code, [{ section, data, isActive: true }]);

      const whileOff = await read(cmsPagesPreviewApi, GERMAN.code);

      await setGermanEnabled(true);

      expect(whileOff).toStrictEqual(await read(cmsPagesPublicApi, GERMAN.code));
      expect(JSON.stringify(whileOff)).toContain(GERMAN_TEXT);
    },
  );

  it("mark the translated section with the language and every other one with English", async () => {
    await insertSectionRows(PageSlug.FAQ, GERMAN.code, [
      { section: MAP.faq.hero, data: HEADED, isActive: true },
    ]);

    const page = await cmsPagesPreviewApi.getFaqPage(GERMAN.code);

    expect(page.hero).toMatchObject(HEADED);
    expect(page.cta).toEqual(FULL_SECTION_DATA[MAP.faq.cta]);
    expect(page.servedLocales).toEqual({
      hero: GERMAN.code,
      content: DEFAULT_LOCALE_CODE,
      cta: DEFAULT_LOCALE_CODE,
      seo: DEFAULT_LOCALE_CODE,
    });
  });

  it.each(READERS)(
    "refuse a language that does not exist before any page query: $name",
    async ({ read }) => {
      const countQueries = watchPageQueries();

      await expect(read(cmsPagesPreviewApi, UNKNOWN_LOCALE_CODE)).rejects.toThrow(NotFoundError);
      expect(countQueries()).toBe(0);
    },
  );

  it.each(READERS)("look a language up once, and English never: $name", async ({ read }) => {
    const countLookups = watchLocaleQueries();

    await read(cmsPagesPreviewApi, GERMAN.code);

    expect(countLookups()).toBe(1);

    await read(cmsPagesPreviewApi, DEFAULT_LOCALE_CODE);

    expect(countLookups()).toBe(1);
  });
});

describe("the public readers beside those of a preview", () => {
  setupLocalizedPageState(() => Promise.resolve());

  it.each(READERS)("still refuse a language that is off: $name", async ({ read }) => {
    const countQueries = watchPageQueries();

    await expect(read(cmsPagesPublicApi, GERMAN.code)).rejects.toThrow(NotFoundError);
    expect(countQueries()).toBe(0);
  });
});
