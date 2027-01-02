import { beforeEach, describe, expect, it, vi } from "vitest";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type HomePageData, type PublicPageSlug } from "@repo/contracts/cms/pages";

import * as englishAbout from "@app/app/(en)/(pages)/about/page";
import * as article from "@app/app/(en)/(pages)/blog/[slug]/page";
import * as englishBlog from "@app/app/(en)/(pages)/blog/page";
import * as englishContact from "@app/app/(en)/(pages)/contact/page";
import * as englishFaq from "@app/app/(en)/(pages)/faq/page";
import * as englishHome from "@app/app/(en)/(pages)/page";
import * as englishStorefront from "@app/app/(en)/(pages)/storefront/page";
import * as localizedAbout from "@app/app/[locale]/(site)/(pages)/about/page";
import * as localizedContact from "@app/app/[locale]/(site)/(pages)/contact/page";
import * as localizedFaq from "@app/app/[locale]/(site)/(pages)/faq/page";
import * as localizedHome from "@app/app/[locale]/(site)/(pages)/page";
import * as localizedStorefront from "@app/app/[locale]/(site)/(pages)/storefront/page";
import { TEST_SITE_URL } from "@app/test/mocks";
import { ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE } from "@app/test/site.fixtures";

const { getPageSeo } = vi.hoisted(() => ({
  getPageSeo: vi.fn<(slug: PublicPageSlug, locale: LocaleCode) => Promise<HomePageData["seo"]>>(),
}));

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/headers", () => ({
  cookies: async () => ({ toString: () => "", getAll: () => [] }),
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

const ENGLISH_FILES = [
  { path: "/", slug: "home", file: englishHome },
  { path: "/storefront", slug: "storefront", file: englishStorefront },
  { path: "/about", slug: "about", file: englishAbout },
  { path: "/blog", slug: "blog", file: englishBlog },
  { path: "/contact", slug: "contact", file: englishContact },
  { path: "/faq", slug: "faq", file: englishFaq },
];

const LOCALIZED_FILES = [
  { path: "/uk", slug: "home", file: localizedHome },
  { path: "/uk/storefront", slug: "storefront", file: localizedStorefront },
  { path: "/uk/about", slug: "about", file: localizedAbout },
  { path: "/uk/contact", slug: "contact", file: localizedContact },
  { path: "/uk/faq", slug: "faq", file: localizedFaq },
];

const requests: string[] = [];

const inUkrainian = () => ({ params: Promise.resolve({ locale: "uk" }) });

const addressOf = (path: string): string => new URL(path, TEST_SITE_URL).href;

beforeEach(() => {
  requests.length = 0;
  getPageSeo.mockReset().mockImplementation(async (slug, locale) => ({
    title: `Stored for ${slug} in ${locale}`,
    description: "Stored",
  }));
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    requests.push(new URL(input instanceof Request ? input.url : input).pathname);

    return Response.json({ post: { title: "Rest days", tags: [], publishedAt: 0 } });
  });
});

describe("the route file of an English address", () => {
  it.each(ENGLISH_FILES)("renders the page of $path", async ({ slug, file }) => {
    await file.default();

    expect(requests).toEqual([`/api/public/pages/${slug}`]);
  });

  it.each(ENGLISH_FILES)("exports the metadata of $path", async ({ path, slug, file }) => {
    const metadata = await file.generateMetadata();

    expect(metadata.title).toBe(`Stored for ${slug} in en`);
    expect(new URL(String(metadata.openGraph?.url)).href).toBe(addressOf(path));
  });

  it("renders the article of its slug, and names it", async () => {
    const atArticle = () => ({ params: Promise.resolve({ slug: "rest-days" }) });

    await article.default(atArticle());

    expect(requests).toEqual(["/api/public/blog/rest-days"]);
    expect(await article.generateMetadata(atArticle())).toMatchObject({
      title: "Rest days | The Discipline Program",
      openGraph: { url: addressOf("/blog/rest-days") },
    });
  });
});

describe("the route file of a localized address", () => {
  it.each(LOCALIZED_FILES)("renders the page of $path", async ({ slug, file }) => {
    await file.default(inUkrainian());

    expect(requests).toEqual([`/api/public/pages/${slug}`]);
  });

  it.each(LOCALIZED_FILES)("exports the metadata of $path", async ({ path, slug, file }) => {
    const metadata = await file.generateMetadata(inUkrainian());

    expect(metadata.title).toBe(`Stored for ${slug} in uk`);
    expect(new URL(String(metadata.openGraph?.url)).href).toBe(addressOf(path));
  });
});
