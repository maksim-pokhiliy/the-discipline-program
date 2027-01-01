import { beforeEach, describe, expect, it, vi } from "vitest";

import { englishRoute, localizedRoute } from "@app/lib/routes";
import { aboutPage } from "@app/modules/about/page";
import { blogPage } from "@app/modules/blog/page";
import { contactPage } from "@app/modules/contact/page";
import { faqPage } from "@app/modules/faq/page";
import { homePage } from "@app/modules/home/page";
import { storefrontPage } from "@app/modules/storefront/page";
import { ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE } from "@app/test/site.fixtures";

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
  cmsPagesPublicApi: { getSitePage: vi.fn() },
}));

const TRANSLATED_PAGES = [
  { slug: "home", page: homePage, path: "/uk" },
  { slug: "storefront", page: storefrontPage, path: "/uk/storefront" },
  { slug: "about", page: aboutPage, path: "/uk/about" },
  { slug: "contact", page: contactPage, path: "/uk/contact" },
  { slug: "faq", page: faqPage, path: "/uk/faq" },
];

const requests: URL[] = [];

beforeEach(() => {
  requests.length = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new URL(input instanceof Request ? input.url : input);

    requests.push(url);

    return Response.json({ seo: { title: `Stored for ${url.pathname}`, description: "Stored" } });
  });
});

describe("the definitions of the pages", () => {
  it.each(TRANSLATED_PAGES)(
    "read the $slug page over the public route in its language",
    async ({ slug, page, path }) => {
      const metadata = await localizedRoute(page).generateMetadata({
        params: Promise.resolve({ locale: "uk" }),
      });

      expect(metadata).toMatchObject({
        title: `Stored for /api/public/pages/${slug}`,
        openGraph: { url: `https://site.test${path}` },
      });
      expect(requests.map(({ pathname }) => pathname)).toEqual([`/api/public/pages/${slug}`]);
      expect(requests[0]?.searchParams.get("locale")).toBe("uk");
    },
  );

  it.each([...TRANSLATED_PAGES, { slug: "blog", page: blogPage }])(
    "read the $slug page in English at its English address",
    async ({ slug, page }) => {
      expect(await englishRoute(page).generateMetadata()).toMatchObject({
        title: `Stored for /api/public/pages/${slug}`,
      });
      expect(requests.map(({ pathname }) => pathname)).toEqual([`/api/public/pages/${slug}`]);
      expect(requests[0]?.searchParams.get("locale") ?? "en").toBe("en");
    },
  );
});
