import { beforeEach, describe, expect, it, vi } from "vitest";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type HomePageData, type PublicPageSlug } from "@repo/contracts/cms/pages";

import { englishRoute, localizedRoute } from "@app/lib/routes";
import { aboutPage } from "@app/modules/about/page";
import { blogPage } from "@app/modules/blog/page";
import { contactPage } from "@app/modules/contact/page";
import { faqPage } from "@app/modules/faq/page";
import { homePage } from "@app/modules/home/page";
import { storefrontPage } from "@app/modules/storefront/page";
import { ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE } from "@app/test/site.fixtures";

const { getPageSeo } = vi.hoisted(() => ({
  getPageSeo: vi.fn<(slug: PublicPageSlug, locale: LocaleCode) => Promise<HomePageData["seo"]>>(),
}));

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/headers", () => ({
  cookies: async () => ({ toString: () => "", getAll: () => [] }),
  headers: async () => new Headers(),
}));
vi.mock("@repo/api-client/server", async () => {
  const { ApiClient } = await import("@repo/api-client");

  return { createNextServerClient: () => new ApiClient({ baseUrl: "https://loopback.test" }) };
});
vi.mock("@repo/api-server/cms", () => ({
  cmsLocalePublicApi: {
    getEnabledLocales: async () => [ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE],
  },
  cmsPagesPublicApi: { getSitePage: vi.fn(), getPageSeo },
}));

const TRANSLATED_PAGES = [
  { slug: "home", page: homePage, path: "/uk" },
  { slug: "storefront", page: storefrontPage, path: "/uk/storefront" },
  { slug: "about", page: aboutPage, path: "/uk/about" },
  { slug: "contact", page: contactPage, path: "/uk/contact" },
  { slug: "faq", page: faqPage, path: "/uk/faq" },
];

const ALL_PAGES = [...TRANSLATED_PAGES, { slug: "blog", page: blogPage }];

const requests: URL[] = [];

const inUkrainian = () => ({ params: Promise.resolve({ locale: "uk" }) });

beforeEach(() => {
  requests.length = 0;
  getPageSeo.mockReset().mockImplementation(async (slug, locale) => ({
    title: `Stored for ${slug} in ${locale}`,
    description: "Stored",
  }));
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    requests.push(new URL(input instanceof Request ? input.url : input));

    return Response.json({ seo: null });
  });
});

describe("the metadata of the pages", () => {
  it.each(TRANSLATED_PAGES)(
    "asks for the seo section of the $slug page in Ukrainian and makes no request",
    async ({ slug, page, path }) => {
      expect(await localizedRoute(page).generateMetadata(inUkrainian())).toMatchObject({
        title: `Stored for ${slug} in uk`,
        openGraph: { url: `https://site.test${path}` },
      });
      expect(getPageSeo.mock.calls).toEqual([[slug, "uk"]]);
      expect(requests).toEqual([]);
    },
  );

  it.each(ALL_PAGES)(
    "asks for the seo section of the $slug page in English and makes no request",
    async ({ slug, page }) => {
      expect(await englishRoute(page).generateMetadata()).toMatchObject({
        title: `Stored for ${slug} in en`,
      });
      expect(getPageSeo.mock.calls).toEqual([[slug, "en"]]);
      expect(requests).toEqual([]);
    },
  );
});

describe("the content of the pages", () => {
  it.each(TRANSLATED_PAGES)(
    "takes one request for the $slug page over the public route in Ukrainian",
    async ({ slug, page }) => {
      await localizedRoute(page).Page(inUkrainian());

      expect(requests.map(({ pathname }) => pathname)).toEqual([`/api/public/pages/${slug}`]);
      expect(requests[0]?.searchParams.get("locale")).toBe("uk");
    },
  );

  it.each(ALL_PAGES)(
    "takes one request for the $slug page over the public route in English",
    async ({ slug, page }) => {
      await englishRoute(page).Page();

      expect(requests.map(({ pathname }) => pathname)).toEqual([`/api/public/pages/${slug}`]);
      expect(requests[0]?.searchParams.get("locale") ?? "en").toBe("en");
    },
  );
});
