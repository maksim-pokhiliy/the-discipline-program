import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiClient } from "@repo/api-client";

import { createPagesAPI } from "./pages";

const pages = createPagesAPI(new ApiClient({ baseUrl: "https://loopback.test" }));
const requested: string[] = [];

beforeEach(() => {
  requested.length = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    requested.push(input instanceof Request ? input.url : String(input));

    return Response.json({});
  });
});

describe("createPagesAPI", () => {
  it.each([
    { slug: "home", read: pages.getHome },
    { slug: "storefront", read: pages.getStorefrontPrograms },
    { slug: "about", read: pages.getAbout },
    { slug: "contact", read: pages.getContact },
    { slug: "faq", read: pages.getFaq },
  ])("asks for the $slug page in the language it is given", async ({ slug, read }) => {
    await read("uk");
    await read("en");

    expect(requested).toEqual([
      `https://loopback.test/api/public/pages/${slug}?locale=uk`,
      `https://loopback.test/api/public/pages/${slug}?locale=en`,
    ]);
  });
});
