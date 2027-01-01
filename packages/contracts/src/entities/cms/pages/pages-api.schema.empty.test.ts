import { describe, expect, it } from "vitest";

import { DEFAULT_LOCALE_CODE } from "../locale";

import {
  adminPageDetailsSchema,
  getAboutPageResponseSchema,
  getBlogPageResponseSchema,
  getContactPageResponseSchema,
  getFaqPageResponseSchema,
  getHomePageResponseSchema,
  getOfferPageResponseSchema,
  getSitePageResponseSchema,
  getStorefrontProgramsPageResponseSchema,
  updatePageSectionBodySchema,
} from "./pages-api.schema";
import { PageSlug } from "./pages.constants";
import { SECTION_DEFAULTS } from "./section-defaults";

const heroStub = {
  title: "t",
  subtitle: "s",
  buttonText: "b",
  buttonHref: "/",
  backgroundImage: "/img",
};

const ctaStub = {
  title: "t",
  subtitle: "s",
  buttonText: "b",
  buttonHref: "/",
};

const titleSubtitleStub = { title: "t", subtitle: "s" };

const seoStub = { title: "t", description: "d" };

const SERVED_LOCALES = {
  home: {
    hero: DEFAULT_LOCALE_CODE,
    whyChoose: DEFAULT_LOCALE_CODE,
    storefront: DEFAULT_LOCALE_CODE,
    reviews: DEFAULT_LOCALE_CODE,
    contact: DEFAULT_LOCALE_CODE,
    seo: DEFAULT_LOCALE_CODE,
  },
  storefront: {
    hero: DEFAULT_LOCALE_CODE,
    grid: DEFAULT_LOCALE_CODE,
    cta: DEFAULT_LOCALE_CODE,
    seo: DEFAULT_LOCALE_CODE,
  },
  about: {
    hero: DEFAULT_LOCALE_CODE,
    journey: DEFAULT_LOCALE_CODE,
    credentials: DEFAULT_LOCALE_CODE,
    personal: DEFAULT_LOCALE_CODE,
    cta: DEFAULT_LOCALE_CODE,
    seo: DEFAULT_LOCALE_CODE,
  },
  blog: { hero: DEFAULT_LOCALE_CODE, grid: DEFAULT_LOCALE_CODE, seo: DEFAULT_LOCALE_CODE },
  contact: { hero: DEFAULT_LOCALE_CODE, form: DEFAULT_LOCALE_CODE, seo: DEFAULT_LOCALE_CODE },
  faq: {
    hero: DEFAULT_LOCALE_CODE,
    content: DEFAULT_LOCALE_CODE,
    cta: DEFAULT_LOCALE_CODE,
    seo: DEFAULT_LOCALE_CODE,
  },
  offer: {
    hero: DEFAULT_LOCALE_CODE,
    requisites: DEFAULT_LOCALE_CODE,
    terms: DEFAULT_LOCALE_CODE,
    seo: DEFAULT_LOCALE_CODE,
  },
  site: {
    navigation: DEFAULT_LOCALE_CODE,
    footer: DEFAULT_LOCALE_CODE,
    leadForm: DEFAULT_LOCALE_CODE,
    errors: DEFAULT_LOCALE_CODE,
  },
};

const NO_SERVED_LOCALES = {
  home: {
    hero: null,
    whyChoose: null,
    storefront: null,
    reviews: null,
    contact: null,
    seo: null,
  },
  storefront: {
    hero: null,
    grid: null,
    cta: null,
    seo: null,
  },
  about: {
    hero: null,
    journey: null,
    credentials: null,
    personal: null,
    cta: null,
    seo: null,
  },
  blog: { hero: null, grid: null, seo: null },
  contact: { hero: null, form: null, seo: null },
  faq: {
    hero: null,
    content: null,
    cta: null,
    seo: null,
  },
  offer: {
    hero: null,
    requisites: null,
    terms: null,
    seo: null,
  },
  site: {
    navigation: null,
    footer: null,
    leadForm: null,
    errors: null,
  },
};

describe("pages-api schema empty collections", () => {
  it("getHomePageResponseSchema accepts empty productsList and reviewsList", () => {
    const result = getHomePageResponseSchema.safeParse({
      servedLocales: SERVED_LOCALES.home,
      hero: heroStub,
      whyChoose: { ...titleSubtitleStub, features: [] },
      storefront: {
        ...titleSubtitleStub,
        buttonText: "b",
        buttonHref: "/",
        freeLabel: "free",
        cardActionLabel: "open",
        modalDismissLabel: "cancel",
        modalActionLabel: "buy",
      },
      reviews: titleSubtitleStub,
      contact: ctaStub,
      seo: seoStub,
      productsList: [],
      reviewsList: [],
    });

    expect(result.success).toBe(true);
  });

  it("getHomePageResponseSchema accepts null sections (cold DB scenario)", () => {
    const result = getHomePageResponseSchema.safeParse({
      servedLocales: NO_SERVED_LOCALES.home,
      hero: null,
      whyChoose: null,
      storefront: null,
      reviews: null,
      contact: null,
      seo: null,
      productsList: [],
      reviewsList: [],
    });

    expect(result.success).toBe(true);
  });

  it("getHomePageResponseSchema rejects missing productsList", () => {
    const result = getHomePageResponseSchema.safeParse({
      servedLocales: SERVED_LOCALES.home,
      hero: heroStub,
      whyChoose: { ...titleSubtitleStub, features: [] },
      storefront: null,
      reviews: titleSubtitleStub,
      contact: ctaStub,
      seo: seoStub,
      reviewsList: [],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([["productsList"]]);
  });

  it("getStorefrontProgramsPageResponseSchema accepts empty productsList", () => {
    const result = getStorefrontProgramsPageResponseSchema.safeParse({
      servedLocales: SERVED_LOCALES.storefront,
      hero: heroStub,
      grid: {
        ...titleSubtitleStub,
        freeLabel: "free",
        cardActionLabel: "open",
        modalDismissLabel: "cancel",
        modalActionLabel: "buy",
      },
      cta: ctaStub,
      seo: seoStub,
      productsList: [],
    });

    expect(result.success).toBe(true);
  });

  it("getStorefrontProgramsPageResponseSchema accepts null sections (cold DB scenario)", () => {
    const result = getStorefrontProgramsPageResponseSchema.safeParse({
      servedLocales: NO_SERVED_LOCALES.storefront,
      hero: null,
      grid: null,
      cta: null,
      seo: null,
      productsList: [],
    });

    expect(result.success).toBe(true);
  });

  it("getAboutPageResponseSchema accepts empty timeline and credentials items", () => {
    const result = getAboutPageResponseSchema.safeParse({
      servedLocales: SERVED_LOCALES.about,
      hero: heroStub,
      journey: { ...titleSubtitleStub, timeline: [] },
      credentials: { ...titleSubtitleStub, items: [] },
      personal: {
        ...titleSubtitleStub,
        description: "d",
        image: "https://example.com/img.png",
        name: "n",
        role: "r",
      },
      cta: ctaStub,
      seo: seoStub,
    });

    expect(result.success).toBe(true);
  });

  it("getAboutPageResponseSchema accepts null sections (cold DB scenario)", () => {
    const result = getAboutPageResponseSchema.safeParse({
      servedLocales: NO_SERVED_LOCALES.about,
      hero: null,
      journey: null,
      credentials: null,
      personal: null,
      cta: null,
      seo: null,
    });

    expect(result.success).toBe(true);
  });

  it("getBlogPageResponseSchema accepts empty posts and categories with no featuredPost", () => {
    const result = getBlogPageResponseSchema.safeParse({
      servedLocales: SERVED_LOCALES.blog,
      hero: { ...titleSubtitleStub },
      grid: {
        ...titleSubtitleStub,
        readMoreLabel: "read",
        minReadSuffix: "min",
        readArticleLabel: "read article",
        notPublishedLabel: "not published",
      },
      seo: seoStub,
      posts: [],
      categories: [],
    });

    expect(result.success).toBe(true);
  });

  it("getBlogPageResponseSchema accepts null sections (cold DB scenario)", () => {
    const result = getBlogPageResponseSchema.safeParse({
      servedLocales: NO_SERVED_LOCALES.blog,
      hero: null,
      grid: null,
      seo: null,
      posts: [],
      categories: [],
    });

    expect(result.success).toBe(true);
  });

  it("getContactPageResponseSchema accepts empty programOptions", () => {
    const result = getContactPageResponseSchema.safeParse({
      servedLocales: SERVED_LOCALES.contact,
      hero: heroStub,
      form: {
        ...titleSubtitleStub,
        successTitle: "ok",
        successMessage: "ok",
        submitLabel: "submit",
        sendAnotherLabel: "again",
        sendingLabel: "sending",
        errorMessage: "oops",
        fieldLabels: { name: "n", contact: "c", program: "p", message: "m" },
        fieldPlaceholders: { contact: "c", message: "m" },
      },
      seo: seoStub,
      programOptions: [],
    });

    expect(result.success).toBe(true);
  });

  it("getContactPageResponseSchema accepts null sections (cold DB scenario)", () => {
    const result = getContactPageResponseSchema.safeParse({
      servedLocales: NO_SERVED_LOCALES.contact,
      hero: null,
      form: null,
      seo: null,
      programOptions: [],
    });

    expect(result.success).toBe(true);
  });

  it("getFaqPageResponseSchema accepts empty items", () => {
    const result = getFaqPageResponseSchema.safeParse({
      servedLocales: SERVED_LOCALES.faq,
      hero: heroStub,
      content: { ...titleSubtitleStub, items: [] },
      cta: ctaStub,
      seo: seoStub,
    });

    expect(result.success).toBe(true);
  });

  it("getFaqPageResponseSchema accepts null sections (cold DB scenario)", () => {
    const result = getFaqPageResponseSchema.safeParse({
      servedLocales: NO_SERVED_LOCALES.faq,
      hero: null,
      content: null,
      cta: null,
      seo: null,
    });

    expect(result.success).toBe(true);
  });

  it("getOfferPageResponseSchema accepts empty requisite rows and terms blocks", () => {
    const result = getOfferPageResponseSchema.safeParse({
      servedLocales: SERVED_LOCALES.offer,
      hero: titleSubtitleStub,
      requisites: { title: "t", items: [] },
      terms: { title: "t", blocks: [] },
      seo: seoStub,
    });

    expect(result.success).toBe(true);
  });

  it("getOfferPageResponseSchema accepts null sections (cold DB scenario)", () => {
    const result = getOfferPageResponseSchema.safeParse({
      servedLocales: NO_SERVED_LOCALES.offer,
      hero: null,
      requisites: null,
      terms: null,
      seo: null,
    });

    expect(result.success).toBe(true);
  });

  it("getSitePageResponseSchema accepts the English defaults of the site sections", () => {
    const result = getSitePageResponseSchema.safeParse({
      servedLocales: SERVED_LOCALES.site,
      navigation: SECTION_DEFAULTS["site:navigation"],
      footer: SECTION_DEFAULTS["site:footer"],
      leadForm: SECTION_DEFAULTS["site:leadForm"],
      errors: SECTION_DEFAULTS["site:errors"],
    });

    expect(result.success).toBe(true);
  });

  it("getSitePageResponseSchema accepts null sections (cold DB scenario)", () => {
    const result = getSitePageResponseSchema.safeParse({
      servedLocales: NO_SERVED_LOCALES.site,
      navigation: null,
      footer: null,
      leadForm: null,
      errors: null,
    });

    expect(result.success).toBe(true);
  });

  it.each([
    [
      "home",
      getHomePageResponseSchema,
      {
        servedLocales: NO_SERVED_LOCALES.home,
        hero: null,
        whyChoose: null,
        storefront: null,
        reviews: null,
        contact: null,
        productsList: [],
        reviewsList: [],
      },
    ],
    [
      "storefront",
      getStorefrontProgramsPageResponseSchema,
      {
        servedLocales: NO_SERVED_LOCALES.storefront,
        hero: null,
        grid: null,
        cta: null,
        productsList: [],
      },
    ],
    [
      "about",
      getAboutPageResponseSchema,
      {
        servedLocales: NO_SERVED_LOCALES.about,
        hero: null,
        journey: null,
        credentials: null,
        personal: null,
        cta: null,
      },
    ],
    [
      "blog",
      getBlogPageResponseSchema,
      { servedLocales: NO_SERVED_LOCALES.blog, hero: null, grid: null, posts: [], categories: [] },
    ],
    [
      "contact",
      getContactPageResponseSchema,
      { servedLocales: NO_SERVED_LOCALES.contact, hero: null, form: null, programOptions: [] },
    ],
    [
      "faq",
      getFaqPageResponseSchema,
      { servedLocales: NO_SERVED_LOCALES.faq, hero: null, content: null, cta: null },
    ],
    [
      "offer",
      getOfferPageResponseSchema,
      { servedLocales: NO_SERVED_LOCALES.offer, hero: null, requisites: null, terms: null },
    ],
  ] as const)("refuses a %s page response without its seo key", (_page, schema, payload) => {
    expect(schema.safeParse({ ...payload, seo: null }).success).toBe(true);

    const result = schema.safeParse(payload);

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toStrictEqual([["seo"]]);
  });

  it("adminPageDetailsSchema accepts empty sections array", () => {
    const result = adminPageDetailsSchema.safeParse({
      slug: PageSlug.HOME,
      locale: DEFAULT_LOCALE_CODE,
      sections: [],
    });

    expect(result.success).toBe(true);
  });

  it("adminPageDetailsSchema rejects missing sections key", () => {
    const result = adminPageDetailsSchema.safeParse({
      slug: PageSlug.HOME,
      locale: DEFAULT_LOCALE_CODE,
    });

    expect(result.success).toBe(false);
  });

  it("adminPageDetailsSchema accepts section with empty data (bootstrap state)", () => {
    const result = adminPageDetailsSchema.safeParse({
      slug: PageSlug.HOME,
      locale: DEFAULT_LOCALE_CODE,
      sections: [
        {
          id: "clxxxxxxxxxxxxxxxxxxx",
          section: "home:hero",
          data: {},
          updatedAt: new Date().toISOString(),
          hasUnreadableData: false,
          translation: null,
        },
      ],
    });

    expect(result.success).toBe(true);
  });

  it("updatePageSectionBodySchema accepts partial section data", () => {
    const result = updatePageSectionBodySchema.safeParse({
      section: "home:hero",
      data: {},
    });

    expect(result.success).toBe(true);
  });

  it("updatePageSectionBodySchema accepts whyChoose with empty feature items", () => {
    const result = updatePageSectionBodySchema.safeParse({
      section: "home:whyChoose",
      data: {
        features: [
          { id: "550e8400-e29b-41d4-a716-446655440000", title: "", description: "", iconName: "" },
        ],
      },
    });

    expect(result.success).toBe(true);
  });

  it("updatePageSectionBodySchema accepts personal section with empty image string", () => {
    const result = updatePageSectionBodySchema.safeParse({
      section: "about:personal",
      data: { title: "Me", image: "" },
    });

    expect(result.success).toBe(true);
  });

  it("updatePageSectionBodySchema accepts contact form with partial fieldLabels", () => {
    const result = updatePageSectionBodySchema.safeParse({
      section: "contact:form",
      data: { fieldLabels: { name: "Name" } },
    });

    expect(result.success).toBe(true);
  });
});
