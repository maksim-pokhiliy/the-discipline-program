import { existsSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { PageSlug, type PublicPageSlug, SECTION_DEFAULTS } from "@repo/contracts/cms/pages";

import { sitePageMetadata } from "@app/lib/seo";
import { shareImagePaths } from "@app/test/share-images";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());

const SHARE_IMAGE = "/images/pages/home/hero.png";
const STORED = { title: "Збережена назва", description: "Збережений опис" };
const ABOUT_DEFAULTS = SECTION_DEFAULTS["about:seo"];

const PAGES: PublicPageSlug[] = [
  PageSlug.HOME,
  PageSlug.STOREFRONT,
  PageSlug.ABOUT,
  PageSlug.BLOG,
  PageSlug.CONTACT,
  PageSlug.FAQ,
];

describe("sitePageMetadata", () => {
  it("returns the stored title and description as they are, also for a shared link", () => {
    const metadata = sitePageMetadata({ slug: PageSlug.ABOUT, locale: "uk", seo: STORED });

    expect(metadata).toMatchObject({ ...STORED, openGraph: STORED });
  });

  it.each(PAGES)("gives the %s page its defaults when nothing is stored", (slug) => {
    const defaults = SECTION_DEFAULTS[`${slug}:seo`];
    const metadata = sitePageMetadata({ slug, locale: "en", seo: null });

    expect(metadata).toMatchObject({ ...defaults, openGraph: defaults });
  });

  it.each([
    { state: "missing", seo: { description: STORED.description } },
    { state: "empty", seo: { title: "", description: STORED.description } },
    { state: "blank", seo: { title: "  \n", description: STORED.description } },
  ])("replaces a title that is $state and keeps the description", ({ seo }) => {
    const expected = { title: ABOUT_DEFAULTS.title, description: STORED.description };

    expect(sitePageMetadata({ slug: PageSlug.ABOUT, locale: "uk", seo })).toMatchObject({
      ...expected,
      openGraph: expected,
    });
  });

  it.each([
    { state: "missing", seo: { title: STORED.title } },
    { state: "blank", seo: { title: STORED.title, description: "   " } },
  ])("replaces a description that is $state and keeps the title", ({ seo }) => {
    const expected = { title: STORED.title, description: ABOUT_DEFAULTS.description };

    expect(sitePageMetadata({ slug: PageSlug.ABOUT, locale: "uk", seo })).toMatchObject({
      ...expected,
      openGraph: expected,
    });
  });

  it.each([
    { slug: PageSlug.HOME, locale: "en", url: "https://site.test" },
    { slug: PageSlug.HOME, locale: "uk", url: "https://site.test/uk" },
    { slug: PageSlug.ABOUT, locale: "en", url: "https://site.test/about" },
    { slug: PageSlug.ABOUT, locale: "uk", url: "https://site.test/uk/about" },
  ] as const)("shares the $slug page in $locale under $url", ({ slug, locale, url }) => {
    expect(sitePageMetadata({ slug, locale, seo: STORED }).openGraph?.url).toBe(url);
  });

  it.each(PAGES)("shares the %s page with the default picture and no keywords", (slug) => {
    const metadata = sitePageMetadata({ slug, locale: "en", seo: null });

    expect(shareImagePaths(metadata.openGraph?.images)).toEqual([SHARE_IMAGE]);
    expect(metadata.keywords ?? null).toBeNull();
  });

  it("shares a picture that is in the public folder", () => {
    const { openGraph } = sitePageMetadata({ slug: PageSlug.HOME, locale: "en", seo: null });
    const [path] = shareImagePaths(openGraph?.images);
    const publicFolder = join(import.meta.dirname, "../../../public");

    expect(path).toBeDefined();
    expect(existsSync(join(publicFolder, path ?? "missing"))).toBe(true);
  });
});
