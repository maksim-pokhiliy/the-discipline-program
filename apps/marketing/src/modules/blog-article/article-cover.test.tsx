import { readdirSync } from "node:fs";
import { join } from "node:path";

import { type Metadata } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { BlogCategory, type BlogPostPageData } from "@repo/contracts/cms/blog";

import { renderOnSite } from "@app/test/render";
import { shareImagePaths } from "@app/test/share-images";

import { BlogArticlePageContent } from ".";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());
vi.mock("@repo/api-client/server", async () => {
  const { ApiClient } = await import("@repo/api-client");

  return { createNextServerClient: () => new ApiClient({ baseUrl: "https://loopback.test" }) };
});

type ArticleRoute = {
  generateMetadata: (props: { params: Promise<{ slug: string }> }) => Promise<Metadata>;
};

const SHARE_IMAGE = "/images/pages/home/hero.png";
const COVER = "/images/pages/about/cover.png";
const SLUG = "first-article";

const articleWith = (coverImage: string | null): BlogPostPageData => ({
  post: {
    id: "ckarticle000000000000001",
    title: "First article",
    slug: SLUG,
    excerpt: "An excerpt",
    content: "The text of the article",
    coverImage,
    publishedAt: new Date("2026-05-04T10:00:00.000Z"),
    readTime: 4,
    isFeatured: false,
    authorName: "An Author",
    category: BlogCategory.UNCATEGORIZED,
    tags: ["strength"],
  },
  relatedPosts: [],
  labels: {},
});

const articleRouteSchema = z.object({
  generateMetadata: z.custom<ArticleRoute["generateMetadata"]>(
    (value) => typeof value === "function",
  ),
});

const readArticleRoute = async (): Promise<ArticleRoute> => {
  const appFolder = join(import.meta.dirname, "../../app");
  const [file] = readdirSync(appFolder, { recursive: true, encoding: "utf8" }).filter((path) =>
    path.endsWith("blog/[slug]/page.tsx"),
  );
  const route: unknown = await import(join(appFolder, file ?? ""));

  return articleRouteSchema.parse(route);
};

const metadataOf = async (article: BlogPostPageData): Promise<Metadata> => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(article));

  const { generateMetadata } = await readArticleRoute();

  return generateMetadata({ params: Promise.resolve({ slug: SLUG }) });
};

const heroImageOf = (article: BlogPostPageData): string => {
  const { container } = renderOnSite(<BlogArticlePageContent slug={SLUG} data={article} />);

  return decodeURIComponent(container.querySelector("img")?.getAttribute("src") ?? "");
};

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("the cover of an article", () => {
  it("is the default picture in a shared link when the article has none", async () => {
    const metadata = await metadataOf(articleWith(null));

    expect(shareImagePaths(metadata.openGraph?.images)).toEqual([SHARE_IMAGE]);
    expect(shareImagePaths(metadata.twitter?.images)).toEqual([SHARE_IMAGE]);
  });

  it("is the article's own picture in a shared link when it has one", async () => {
    const metadata = await metadataOf(articleWith(COVER));

    expect(shareImagePaths(metadata.openGraph?.images)).toEqual([COVER]);
    expect(shareImagePaths(metadata.twitter?.images)).toEqual([COVER]);
  });

  it("is the default picture at the top of the page when the article has none", () => {
    expect(heroImageOf(articleWith(null))).toContain(SHARE_IMAGE);
  });
});
