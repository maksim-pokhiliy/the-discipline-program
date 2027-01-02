import { afterEach, describe, expect, it, vi } from "vitest";

import { type AuthenticatedHandler, type RouteHandler } from "@repo/api-routes/types";
import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import { ERROR_CODES, NotFoundError } from "@repo/errors";

const { getPageBySlug } = vi.hoisted(() => ({
  getPageBySlug: vi.fn<(slug: string, locale: LocaleCode) => Promise<unknown>>(),
}));

vi.mock("@app/lib/server/auth", async () => {
  const { withPublicRoute } = await import("@repo/api-routes");

  return {
    withAdminAuth: (handler: AuthenticatedHandler): RouteHandler =>
      withPublicRoute((request, context) => handler(request, context, "admin-1")),
  };
});
vi.mock("@app/lib/server/cms-pages-admin-api", () => ({ cmsPagesAdminApi: { getPageBySlug } }));
vi.mock("@repo/env/base", () => ({ baseEnv: {} }));

import { GET } from "./route";

const read = (slug: string, query = ""): Promise<Response> =>
  GET(new Request(`https://admin.example.com/api/admin/pages/${slug}${query}`), {
    params: Promise.resolve({ slug }),
  });

afterEach(() => {
  vi.resetAllMocks();
});

describe("admin page details GET", () => {
  it.each([
    { query: "?locale=uk", locale: "uk" },
    { query: "", locale: DEFAULT_LOCALE_CODE },
  ])(
    "reads the page in $locale, which the query asks for or leaves out",
    async ({ query, locale }) => {
      const details = { slug: "about", locale, sections: [] };

      getPageBySlug.mockResolvedValue(details);

      const response = await read("about", query);

      expect(getPageBySlug).toHaveBeenCalledExactlyOnceWith("about", locale);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(details);
    },
  );

  it("answers 404 for a language the catalog does not have", async () => {
    getPageBySlug.mockRejectedValue(new NotFoundError("Locale not found"));

    const response = await read("about", "?locale=xx");

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: ERROR_CODES.NOT_FOUND } });
  });

  it.each([
    { refused: "a malformed language", slug: "about", query: "?locale=UK" },
    { refused: "an unknown page", slug: "nope", query: "" },
  ])("refuses $refused with 400 and reads nothing", async ({ slug, query }) => {
    const response = await read(slug, query);

    expect(response.status).toBe(400);
    expect(getPageBySlug).not.toHaveBeenCalled();
  });
});
