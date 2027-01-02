import { describe, expect, it, vi } from "vitest";

import { PageSlug } from "@repo/contracts/cms/pages";

import { generateStructuredData, sitePageUrl } from "@app/lib/seo";
import { ENGLISH_PRODUCT } from "@app/test/page-data.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());

describe("the structured list of programs", () => {
  it.each([
    { locale: "en", url: "https://site.test/storefront" },
    { locale: "uk", url: "https://site.test/uk/storefront" },
  ])("leads each program to the address its page gives, in $locale", ({ locale, url }) => {
    const list = generateStructuredData("storefront", {
      products: [ENGLISH_PRODUCT],
      url: sitePageUrl(PageSlug.STOREFRONT, locale),
    });

    expect(list).toMatchObject({
      itemListElement: [{ position: 1, name: ENGLISH_PRODUCT.title, url }],
    });
  });
});
