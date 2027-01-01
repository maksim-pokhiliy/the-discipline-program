import { afterEach, describe, expect, it, vi } from "vitest";

import { BlogCategory } from "@repo/contracts/cms/blog";

import { generateMetadata } from "./page";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/api-client/server", async () => {
  const { ApiClient } = await import("@repo/api-client");

  return { createNextServerClient: () => new ApiClient({ baseUrl: "https://loopback.test" }) };
});

const PUBLISHED_AT = "2026-05-04T10:00:00.000Z";

const ARTICLE = {
  post: {
    title: "First article",
    excerpt: "An excerpt",
    coverImage: null,
    publishedAt: PUBLISHED_AT,
    authorName: "An Author",
    category: BlogCategory.UNCATEGORIZED,
    tags: ["strength", "habits"],
  },
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the metadata of an article", () => {
  it("is the article's own when its date arrives as text", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(ARTICLE));

    const metadata = await generateMetadata({ params: Promise.resolve({ slug: "first-article" }) });

    expect(metadata).toMatchObject({
      title: "First article | The Discipline Program",
      description: "An excerpt",
      keywords: "strength, habits",
      openGraph: {
        type: "article",
        url: "https://site.test/blog/first-article",
        publishedTime: PUBLISHED_AT,
      },
    });
  });
});
