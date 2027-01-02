import { describe, expect, it, vi } from "vitest";

import { notFoundMetadata, rootMetadata, SEO_CONFIG } from "@app/lib/seo";
import { TEST_SITE_URL } from "@app/test/mocks";
import { shareImagePaths } from "@app/test/share-images";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());

const SHARE_IMAGE = "/images/pages/home/hero.png";

describe("notFoundMetadata", () => {
  it("titles the page, keeps it out of the index and says nothing else", () => {
    const metadata = notFoundMetadata("Сторінки немає");

    expect(metadata.title).toBe("Сторінки немає — The Discipline Program");
    expect(metadata.robots).toMatchObject({ index: false });
    expect(metadata.description ?? null).toBeNull();
    expect(metadata.openGraph ?? null).toBeNull();
  });
});

describe("rootMetadata", () => {
  it("is the site's name, address and picture, with no description and no keywords", () => {
    expect(rootMetadata.title).toBe("The Discipline Program");
    expect(rootMetadata.metadataBase).toEqual(new URL(TEST_SITE_URL));
    expect(rootMetadata.openGraph).toMatchObject({
      type: "website",
      siteName: "The Discipline Program",
    });
    expect(shareImagePaths(rootMetadata.openGraph?.images)).toEqual([SHARE_IMAGE]);
    expect(rootMetadata.description ?? null).toBeNull();
    expect(rootMetadata.keywords ?? null).toBeNull();
  });
});

describe("SEO_CONFIG", () => {
  it("names the picture of the home page as the default one", () => {
    expect(SEO_CONFIG.defaultOgImage).toBe(SHARE_IMAGE);
  });
});
