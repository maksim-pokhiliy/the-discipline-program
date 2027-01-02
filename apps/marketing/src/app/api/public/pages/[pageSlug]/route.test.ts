import { afterEach, describe, expect, it, vi } from "vitest";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import { ERROR_CODES, NotFoundError } from "@repo/errors";

import { GET } from "./route";

const readers = vi.hoisted(() => {
  const reader = () => vi.fn<(locale: LocaleCode) => Promise<unknown>>();

  return {
    getHomePage: reader(),
    getStorefrontProgramsPage: reader(),
    getAboutPage: reader(),
    getBlogPage: reader(),
    getContactPage: reader(),
    getFaqPage: reader(),
    getOfferPage: reader(),
    getSitePage: reader(),
  };
});

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/api-server/cms", () => ({ cmsPagesPublicApi: readers }));

const pageOf = (keys: readonly string[], rest: Record<string, unknown> = {}) => ({
  ...Object.fromEntries(keys.map((key) => [key, null])),
  servedLocales: Object.fromEntries(keys.map((key, index) => [key, index === 0 ? "uk" : null])),
  ...rest,
});

const PAGES = [
  {
    slug: "home",
    reader: readers.getHomePage,
    page: pageOf(["hero", "whyChoose", "storefront", "reviews", "contact", "seo"], {
      productsList: [],
      reviewsList: [],
    }),
  },
  {
    slug: "storefront",
    reader: readers.getStorefrontProgramsPage,
    page: pageOf(["hero", "grid", "cta", "seo"], { productsList: [] }),
  },
  {
    slug: "about",
    reader: readers.getAboutPage,
    page: pageOf(["hero", "journey", "credentials", "personal", "cta", "seo"]),
  },
  {
    slug: "blog",
    reader: readers.getBlogPage,
    page: pageOf(["hero", "grid", "seo"], { posts: [], categories: [] }),
  },
  {
    slug: "contact",
    reader: readers.getContactPage,
    page: pageOf(["hero", "form", "seo"], {
      programOptions: [{ slug: "strength", title: "Strength", servedLocale: "en" }],
    }),
  },
  { slug: "faq", reader: readers.getFaqPage, page: pageOf(["hero", "content", "cta", "seo"]) },
  {
    slug: "offer",
    reader: readers.getOfferPage,
    page: pageOf(["hero", "requisites", "terms", "seo"]),
  },
  {
    slug: "site",
    reader: readers.getSitePage,
    page: pageOf(["navigation", "footer", "leadForm", "errors"]),
  },
];

const get = (pageSlug: string, query = ""): Promise<Response> =>
  GET(new Request(`https://site.test/api/public/pages/${pageSlug}${query}`), {
    params: Promise.resolve({ pageSlug }),
  });

afterEach(() => {
  vi.resetAllMocks();
});

describe("public pages GET", () => {
  it.each(PAGES)(
    "answers the $slug page with its marks and without a key the schema does not name",
    async ({ slug, reader, page }) => {
      reader.mockResolvedValue({ ...page, internal: "secret" });

      const response = await get(slug, "?locale=uk");

      expect(response.status).toBe(200);
      expect(await response.json()).toStrictEqual(page);
      expect(reader).toHaveBeenCalledExactlyOnceWith("uk");
    },
  );

  it.each(["", "?locale=en"])("asks the reader for English with the query %j", async (query) => {
    readers.getFaqPage.mockResolvedValue(pageOf(["hero", "content", "cta", "seo"]));

    expect((await get("faq", query)).status).toBe(200);
    expect(readers.getFaqPage).toHaveBeenCalledExactlyOnceWith("en");
  });

  it("answers 404 for a language the reader refuses", async () => {
    readers.getAboutPage.mockRejectedValue(new NotFoundError("Locale not found"));

    const response = await get("about", "?locale=de");

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: ERROR_CODES.NOT_FOUND } });
  });

  it.each(["UK", "u", "abcd", "faq", "api"])(
    "answers 400 for the language code %s and reads nothing",
    async (code) => {
      const response = await get("about", `?locale=${code}`);

      expect(response.status).toBe(400);
      expect(readers.getAboutPage).not.toHaveBeenCalled();
    },
  );

  it("answers 400 for a page it does not know", async () => {
    expect((await get("nope")).status).toBe(400);
  });
});
