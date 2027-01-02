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
  type PublicPageSlug,
  PageSlug,
  PAGE_SECTIONS_MAP,
} from "@repo/contracts/cms/pages";

import { prisma } from "../../../db/client";
import { mapToReview } from "../../../mappers/cms";
import { notImplemented } from "../../../utils";
import { cmsBlogPublicApi } from "../blog/public";
import { assertPublicLocale } from "../locale/locale-access";
import { readProgramOptions, readServedProducts } from "../product/served-products";

import { readServedSection, readServedSections } from "./served-sections";

const HOME_PAGE_PRODUCTS_LIMIT = 6;
const HOME_PAGE_REVIEWS_LIMIT = 12;

export const cmsPagesPublicApi = {
  getHomePage: async (locale: LocaleCode = DEFAULT_LOCALE_CODE): Promise<HomePageData> => {
    await assertPublicLocale(locale);

    const [pick, products, activeReviews] = await Promise.all([
      readServedSections(PageSlug.HOME, locale),
      readServedProducts(locale, HOME_PAGE_PRODUCTS_LIMIT),
      prisma.marketingReview.findMany({
        where: { isActive: true },
        take: HOME_PAGE_REVIEWS_LIMIT,
      }),
    ]);

    const map = PAGE_SECTIONS_MAP.home;
    const hero = pick(map.hero);
    const whyChoose = pick(map.whyChoose);
    const storefront = pick(map.storefront);
    const reviews = pick(map.reviews);
    const contact = pick(map.contact);
    const seo = pick(map.seo);

    return {
      hero: hero.data,
      whyChoose: whyChoose.data,
      storefront: storefront.data,
      reviews: reviews.data,
      contact: contact.data,
      seo: seo.data,
      servedLocales: {
        hero: hero.servedLocale,
        whyChoose: whyChoose.servedLocale,
        storefront: storefront.servedLocale,
        reviews: reviews.servedLocale,
        contact: contact.servedLocale,
        seo: seo.servedLocale,
      },
      productsList: products,
      reviewsList: activeReviews.map(mapToReview),
    };
  },

  getStorefrontProgramsPage: async (
    locale: LocaleCode = DEFAULT_LOCALE_CODE,
  ): Promise<StorefrontProgramsPageData> => {
    await assertPublicLocale(locale);

    const [pick, products] = await Promise.all([
      readServedSections(PageSlug.STOREFRONT, locale),
      readServedProducts(locale),
    ]);

    const map = PAGE_SECTIONS_MAP.storefront;
    const hero = pick(map.hero);
    const grid = pick(map.grid);
    const cta = pick(map.cta);
    const seo = pick(map.seo);

    return {
      hero: hero.data,
      grid: grid.data,
      cta: cta.data,
      seo: seo.data,
      servedLocales: {
        hero: hero.servedLocale,
        grid: grid.servedLocale,
        cta: cta.servedLocale,
        seo: seo.servedLocale,
      },
      productsList: products,
    };
  },

  getAboutPage: async (locale: LocaleCode = DEFAULT_LOCALE_CODE): Promise<AboutPageData> => {
    await assertPublicLocale(locale);

    const pick = await readServedSections(PageSlug.ABOUT, locale);
    const map = PAGE_SECTIONS_MAP.about;
    const hero = pick(map.hero);
    const journey = pick(map.journey);
    const credentials = pick(map.credentials);
    const personal = pick(map.personal);
    const cta = pick(map.cta);
    const seo = pick(map.seo);

    return {
      hero: hero.data,
      journey: journey.data,
      credentials: credentials.data,
      personal: personal.data,
      cta: cta.data,
      seo: seo.data,
      servedLocales: {
        hero: hero.servedLocale,
        journey: journey.servedLocale,
        credentials: credentials.servedLocale,
        personal: personal.servedLocale,
        cta: cta.servedLocale,
        seo: seo.servedLocale,
      },
    };
  },

  getBlogPage: async (locale: LocaleCode = DEFAULT_LOCALE_CODE): Promise<BlogPageData> => {
    await assertPublicLocale(locale);

    const [pick, publicPosts] = await Promise.all([
      readServedSections(PageSlug.BLOG, locale),
      cmsBlogPublicApi.listPublished(),
    ]);

    const map = PAGE_SECTIONS_MAP.blog;
    const hero = pick(map.hero);
    const grid = pick(map.grid);
    const seo = pick(map.seo);

    return {
      hero: hero.data,
      grid: grid.data,
      seo: seo.data,
      servedLocales: {
        hero: hero.servedLocale,
        grid: grid.servedLocale,
        seo: seo.servedLocale,
      },
      featuredPost: publicPosts.find((p) => p.isFeatured) || publicPosts[0],
      posts: publicPosts,
      categories: [...new Set(publicPosts.map((p) => p.category))],
    };
  },

  getContactPage: async (locale: LocaleCode = DEFAULT_LOCALE_CODE): Promise<ContactPageData> => {
    await assertPublicLocale(locale);

    const [pick, products] = await Promise.all([
      readServedSections(PageSlug.CONTACT, locale),
      readProgramOptions(locale),
    ]);

    const map = PAGE_SECTIONS_MAP.contact;
    const hero = pick(map.hero);
    const form = pick(map.form);
    const seo = pick(map.seo);

    return {
      hero: hero.data,
      form: form.data,
      seo: seo.data,
      servedLocales: {
        hero: hero.servedLocale,
        form: form.servedLocale,
        seo: seo.servedLocale,
      },
      programOptions: products,
    };
  },

  getFaqPage: async (locale: LocaleCode = DEFAULT_LOCALE_CODE): Promise<FaqPageData> => {
    await assertPublicLocale(locale);

    const pick = await readServedSections(PageSlug.FAQ, locale);
    const map = PAGE_SECTIONS_MAP.faq;
    const hero = pick(map.hero);
    const content = pick(map.content);
    const cta = pick(map.cta);
    const seo = pick(map.seo);

    return {
      hero: hero.data,
      content: content.data,
      cta: cta.data,
      seo: seo.data,
      servedLocales: {
        hero: hero.servedLocale,
        content: content.servedLocale,
        cta: cta.servedLocale,
        seo: seo.servedLocale,
      },
    };
  },

  getOfferPage: async (locale: LocaleCode = DEFAULT_LOCALE_CODE): Promise<OfferPageData> => {
    await assertPublicLocale(locale);

    const pick = await readServedSections(PageSlug.OFFER, locale);
    const map = PAGE_SECTIONS_MAP.offer;
    const hero = pick(map.hero);
    const requisites = pick(map.requisites);
    const terms = pick(map.terms);
    const seo = pick(map.seo);

    return {
      hero: hero.data,
      requisites: requisites.data,
      terms: terms.data,
      seo: seo.data,
      servedLocales: {
        hero: hero.servedLocale,
        requisites: requisites.servedLocale,
        terms: terms.servedLocale,
        seo: seo.servedLocale,
      },
    };
  },

  getSitePage: async (locale: LocaleCode = DEFAULT_LOCALE_CODE): Promise<SitePageData> => {
    await assertPublicLocale(locale);

    const pick = await readServedSections(PageSlug.SITE, locale);
    const map = PAGE_SECTIONS_MAP.site;
    const navigation = pick(map.navigation);
    const footer = pick(map.footer);
    const leadForm = pick(map.leadForm);
    const errors = pick(map.errors);

    return {
      navigation: navigation.data,
      footer: footer.data,
      leadForm: leadForm.data,
      errors: errors.data,
      servedLocales: {
        navigation: navigation.servedLocale,
        footer: footer.servedLocale,
        leadForm: leadForm.servedLocale,
        errors: errors.servedLocale,
      },
    };
  },

  getPageSeo: async (
    slug: PublicPageSlug,
    locale: LocaleCode = DEFAULT_LOCALE_CODE,
  ): Promise<HomePageData["seo"]> => {
    await assertPublicLocale(locale);

    const seo = await readServedSection(slug, PAGE_SECTIONS_MAP[slug].seo, locale);

    return seo.data;
  },
};

export const cmsPagesPreviewApi: typeof cmsPagesPublicApi = {
  getHomePage: async () => notImplemented("cmsPagesPreviewApi.getHomePage"),
  getStorefrontProgramsPage: async () =>
    notImplemented("cmsPagesPreviewApi.getStorefrontProgramsPage"),
  getAboutPage: async () => notImplemented("cmsPagesPreviewApi.getAboutPage"),
  getBlogPage: async () => notImplemented("cmsPagesPreviewApi.getBlogPage"),
  getContactPage: async () => notImplemented("cmsPagesPreviewApi.getContactPage"),
  getFaqPage: async () => notImplemented("cmsPagesPreviewApi.getFaqPage"),
  getOfferPage: async () => notImplemented("cmsPagesPreviewApi.getOfferPage"),
  getSitePage: async () => notImplemented("cmsPagesPreviewApi.getSitePage"),
  getPageSeo: async () => notImplemented("cmsPagesPreviewApi.getPageSeo"),
};
