import { beforeEach, describe, expect, it, vi } from "vitest";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import { ERROR_CODES, NotFoundError } from "@repo/errors";

import { clearCookies } from "@app/test/cookies";
import { openPreviewOf, watchLog } from "@app/test/preview";

const { publicReaders, previewReaders } = vi.hoisted(() => {
  const reader = () => vi.fn<(locale: LocaleCode) => Promise<unknown>>();

  const readers = () => ({
    getHomePage: reader(),
    getStorefrontProgramsPage: reader(),
    getAboutPage: reader(),
    getBlogPage: reader(),
    getContactPage: reader(),
    getFaqPage: reader(),
    getOfferPage: reader(),
    getSitePage: reader(),
  });

  return { publicReaders: readers(), previewReaders: readers() };
});

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/api-server/cms", () => ({
  cmsPagesPublicApi: publicReaders,
  cmsPagesPreviewApi: previewReaders,
}));

import { GET } from "./route";

const pageOf = (keys: readonly string[], rest: Record<string, unknown> = {}) => ({
  ...Object.fromEntries(keys.map((key) => [key, null])),
  servedLocales: Object.fromEntries(keys.map((key, index) => [key, index === 0 ? "uk" : null])),
  ...rest,
});

const ABOUT = pageOf(["hero", "journey", "credentials", "personal", "cta", "seo"]);

const PAGES = [
  {
    slug: "home",
    name: "getHomePage",
    page: pageOf(["hero", "whyChoose", "storefront", "reviews", "contact", "seo"], {
      productsList: [],
      reviewsList: [],
    }),
  },
  {
    slug: "storefront",
    name: "getStorefrontProgramsPage",
    page: pageOf(["hero", "grid", "cta", "seo"], { productsList: [] }),
  },
  { slug: "about", name: "getAboutPage", page: ABOUT },
  {
    slug: "blog",
    name: "getBlogPage",
    page: pageOf(["hero", "grid", "seo"], { posts: [], categories: [] }),
  },
  {
    slug: "contact",
    name: "getContactPage",
    page: pageOf(["hero", "form", "seo"], { programOptions: [] }),
  },
  { slug: "faq", name: "getFaqPage", page: pageOf(["hero", "content", "cta", "seo"]) },
  { slug: "offer", name: "getOfferPage", page: pageOf(["hero", "requisites", "terms", "seo"]) },
  {
    slug: "site",
    name: "getSitePage",
    page: pageOf(["navigation", "footer", "leadForm", "errors"]),
  },
] as const;

const get = (pageSlug: string, locale: string): Promise<Response> =>
  GET(new Request(`https://site.test/api/public/pages/${pageSlug}?locale=${locale}`), {
    params: Promise.resolve({ pageSlug }),
  });

beforeEach(() => {
  vi.resetAllMocks();
  watchLog();
  clearCookies();

  for (const reader of Object.values(publicReaders)) {
    reader.mockRejectedValue(new NotFoundError("Locale uk not found"));
  }
});

describe("a page of the public API with a pass for its language", () => {
  it.each(PAGES)("comes from the readers of a preview: $slug", async ({ slug, name, page }) => {
    previewReaders[name].mockResolvedValue(page);
    openPreviewOf("uk");

    const response = await get(slug, "uk");

    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual(page);
    expect(previewReaders[name]).toHaveBeenCalledExactlyOnceWith("uk");
    expect(publicReaders[name]).not.toHaveBeenCalled();
  });
});

describe("a page of the public API with a pass for another language", () => {
  it("is not found while its language is off", async () => {
    previewReaders.getAboutPage.mockResolvedValue(ABOUT);
    openPreviewOf("pl");

    const response = await get("about", "uk");

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: ERROR_CODES.NOT_FOUND } });
    expect(previewReaders.getAboutPage).not.toHaveBeenCalled();
  });

  it("comes from the public readers in English", async () => {
    publicReaders.getAboutPage.mockResolvedValue(ABOUT);
    openPreviewOf("uk");

    expect((await get("about", "en")).status).toBe(200);
    expect(publicReaders.getAboutPage).toHaveBeenCalledExactlyOnceWith("en");
    expect(previewReaders.getAboutPage).not.toHaveBeenCalled();
  });

  it("is a wrong request for a wrong code, as without a pass", async () => {
    openPreviewOf("uk");

    expect((await get("about", "UK")).status).toBe(400);
  });
});
