import { type Prisma } from "@prisma/client";

import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import {
  type HomePageData,
  type StorefrontProgramsPageData,
  type AboutPageData,
  type BlogPageData,
  type ContactPageData,
  type FaqPageData,
  type OfferPageData,
  type SitePageData,
  type SectionSchemaKey,
  PageSlug,
  PAGE_SECTIONS_MAP,
} from "@repo/contracts/cms/pages";

import { prisma } from "../../../db/client";
import { defaultMonitoring } from "../../../infrastructure/monitoring";
import { mapToReview } from "../../../mappers/cms";
import { cmsBlogPublicApi } from "../blog/public";
import { assertPublicLocale } from "../locale/locale-access";
import { readProgramOptions, readServedProducts } from "../product/served-products";

import { parseServedSectionData, type SectionData } from "./page-sections";

const HOME_PAGE_PRODUCTS_LIMIT = 6;
const HOME_PAGE_REVIEWS_LIMIT = 12;

type SectionRow = { section: string; locale: string; data: Prisma.JsonValue };

type SectionPicker = <TKey extends SectionSchemaKey>(sectionName: TKey) => SectionData<TKey> | null;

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

const readSections = async (pageSlug: PageSlug, locale: LocaleCode): Promise<SectionPicker> => {
  const chain = localeChain(locale);
  const rows = await prisma.marketingPageSection.findMany({
    where: { pageSlug, isActive: true, locale: { in: chain } },
    select: { section: true, locale: true, data: true },
  });
  const rowsByLocale = chain.map((code) => rows.filter((row) => row.locale === code));

  return (sectionName) => {
    for (const localeRows of rowsByLocale) {
      const data = extractSectionDataOrNull(localeRows, sectionName);

      if (data !== null) {
        return data;
      }
    }

    return null;
  };
};

export const cmsPagesPublicApi = {
  getHomePage: async (locale: LocaleCode = DEFAULT_LOCALE_CODE): Promise<HomePageData> => {
    await assertPublicLocale(locale);

    const [pick, products, reviews] = await Promise.all([
      readSections(PageSlug.HOME, locale),
      readServedProducts(locale, HOME_PAGE_PRODUCTS_LIMIT),
      prisma.marketingReview.findMany({
        where: { isActive: true },
        take: HOME_PAGE_REVIEWS_LIMIT,
      }),
    ]);

    const map = PAGE_SECTIONS_MAP.home;

    return {
      hero: pick(map.hero),
      whyChoose: pick(map.whyChoose),
      storefront: pick(map.storefront),
      reviews: pick(map.reviews),
      contact: pick(map.contact),
      seo: pick(map.seo),
      servedLocales: {
        hero: null,
        whyChoose: null,
        storefront: null,
        reviews: null,
        contact: null,
        seo: null,
      },
      productsList: products,
      reviewsList: reviews.map(mapToReview),
    };
  },

  getStorefrontProgramsPage: async (
    locale: LocaleCode = DEFAULT_LOCALE_CODE,
  ): Promise<StorefrontProgramsPageData> => {
    await assertPublicLocale(locale);

    const [pick, products] = await Promise.all([
      readSections(PageSlug.STOREFRONT, locale),
      readServedProducts(locale),
    ]);

    const map = PAGE_SECTIONS_MAP.storefront;

    return {
      hero: pick(map.hero),
      grid: pick(map.grid),
      cta: pick(map.cta),
      seo: pick(map.seo),
      servedLocales: {
        hero: null,
        grid: null,
        cta: null,
        seo: null,
      },
      productsList: products,
    };
  },

  getAboutPage: async (locale: LocaleCode = DEFAULT_LOCALE_CODE): Promise<AboutPageData> => {
    await assertPublicLocale(locale);

    const pick = await readSections(PageSlug.ABOUT, locale);
    const map = PAGE_SECTIONS_MAP.about;

    return {
      hero: pick(map.hero),
      journey: pick(map.journey),
      credentials: pick(map.credentials),
      personal: pick(map.personal),
      cta: pick(map.cta),
      seo: pick(map.seo),
      servedLocales: {
        hero: null,
        journey: null,
        credentials: null,
        personal: null,
        cta: null,
        seo: null,
      },
    };
  },

  getBlogPage: async (locale: LocaleCode = DEFAULT_LOCALE_CODE): Promise<BlogPageData> => {
    await assertPublicLocale(locale);

    const [pick, publicPosts] = await Promise.all([
      readSections(PageSlug.BLOG, locale),
      cmsBlogPublicApi.listPublished(),
    ]);

    return {
      hero: pick(PAGE_SECTIONS_MAP.blog.hero),
      grid: pick(PAGE_SECTIONS_MAP.blog.grid),
      seo: pick(PAGE_SECTIONS_MAP.blog.seo),
      servedLocales: {
        hero: null,
        grid: null,
        seo: null,
      },
      featuredPost: publicPosts.find((p) => p.isFeatured) || publicPosts[0],
      posts: publicPosts,
      categories: [...new Set(publicPosts.map((p) => p.category))],
    };
  },

  getContactPage: async (locale: LocaleCode = DEFAULT_LOCALE_CODE): Promise<ContactPageData> => {
    await assertPublicLocale(locale);

    const [pick, products] = await Promise.all([
      readSections(PageSlug.CONTACT, locale),
      readProgramOptions(locale),
    ]);

    const map = PAGE_SECTIONS_MAP.contact;

    return {
      hero: pick(map.hero),
      form: pick(map.form),
      seo: pick(map.seo),
      servedLocales: {
        hero: null,
        form: null,
        seo: null,
      },
      programOptions: products,
    };
  },

  getFaqPage: async (locale: LocaleCode = DEFAULT_LOCALE_CODE): Promise<FaqPageData> => {
    await assertPublicLocale(locale);

    const pick = await readSections(PageSlug.FAQ, locale);
    const map = PAGE_SECTIONS_MAP.faq;

    return {
      hero: pick(map.hero),
      content: pick(map.content),
      cta: pick(map.cta),
      seo: pick(map.seo),
      servedLocales: {
        hero: null,
        content: null,
        cta: null,
        seo: null,
      },
    };
  },

  getOfferPage: async (locale: LocaleCode = DEFAULT_LOCALE_CODE): Promise<OfferPageData> => {
    await assertPublicLocale(locale);

    const pick = await readSections(PageSlug.OFFER, locale);
    const map = PAGE_SECTIONS_MAP.offer;

    return {
      hero: pick(map.hero),
      requisites: pick(map.requisites),
      terms: pick(map.terms),
      seo: pick(map.seo),
      servedLocales: {
        hero: null,
        requisites: null,
        terms: null,
        seo: null,
      },
    };
  },

  getSitePage: async (locale: LocaleCode = DEFAULT_LOCALE_CODE): Promise<SitePageData> => {
    await assertPublicLocale(locale);

    const pick = await readSections(PageSlug.SITE, locale);
    const map = PAGE_SECTIONS_MAP.site;

    return {
      navigation: pick(map.navigation),
      footer: pick(map.footer),
      leadForm: pick(map.leadForm),
      errors: pick(map.errors),
      servedLocales: {
        navigation: null,
        footer: null,
        leadForm: null,
        errors: null,
      },
    };
  },
};
