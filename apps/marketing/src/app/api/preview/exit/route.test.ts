import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PREVIEW_COOKIE, readSetCookies } from "@app/test/preview";

import * as route from "./route";

const { databaseRead } = vi.hoisted(() => ({ databaseRead: vi.fn<() => Promise<never>>() }));

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/api-server/cms", () => ({
  cmsLocalePublicApi: { getEnabledLocales: databaseRead },
  cmsLocalePreviewApi: { getCatalog: databaseRead },
  cmsPagesPublicApi: { getSitePage: databaseRead, getPageSeo: databaseRead },
  cmsPagesPreviewApi: { getSitePage: databaseRead, getPageSeo: databaseRead },
}));

const SAME_ORIGIN = { "sec-fetch-site": "same-origin" };
const HTTP_METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];

const leave = (query: string, headers: Record<string, string> = SAME_ORIGIN): Promise<Response> =>
  route.POST(
    new Request(`https://site.test/api/preview/exit${query}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
    }),
    { params: Promise.resolve({}) },
  );

const queryOf = (to: string): string => `?to=${encodeURIComponent(to)}`;

const expectEnded = (response: Response, location: string): void => {
  const [cookie, ...others] = readSetCookies(response);
  const isPast =
    cookie?.attributes.get("max-age") === "0" ||
    Date.parse(cookie?.attributes.get("expires") ?? "") <= Date.now();

  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe(location);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(others).toEqual([]);
  expect(cookie).toMatchObject({ name: PREVIEW_COOKIE, value: "" });
  expect(cookie?.attributes.get("path")).toBe("/");
  expect(cookie?.attributes.has("domain")).toBe(false);
  expect(isPast).toBe(true);
};

beforeEach(() => {
  databaseRead.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the exit from a preview, pressed on the site", () => {
  it.each(["/about?x=1", "/blog/x", "/"])("ends it and leads to %s", async (to) => {
    expectEnded(await leave(queryOf(to)), to);
    expect(databaseRead).not.toHaveBeenCalled();
  });

  it("ends it in a browser that does not say where the form stood", async () => {
    expectEnded(await leave(queryOf("/about?x=1"), {}), "/about?x=1");
  });

  it("writes an address with letters outside ASCII as a header can hold it", async () => {
    expectEnded(
      await leave(queryOf("/blog/сила?q=їжа")),
      "/blog/%D1%81%D0%B8%D0%BB%D0%B0?q=%D1%97%D0%B6%D0%B0",
    );
  });

  it.each([
    ["no address", ""],
    ["an empty address", "?to="],
    ["another site", queryOf("https://evil.test/")],
    ["another site without a scheme", queryOf("//evil.test/a")],
    ["another site behind a backslash", queryOf("/\\evil.test")],
    ["another site behind a tab", queryOf("/\t/evil.test")],
    ["another site behind a dot", queryOf("/.//evil.test")],
    ["another site behind two dots", queryOf("/..//evil.test/x")],
    ["a script", queryOf("javascript:alert(1)")],
  ])("ends it and leads to the home page for %s", async (_name, query) => {
    expectEnded(await leave(query), "/");
  });
});

describe("the exit from a preview, posted from elsewhere", () => {
  it.each(["cross-site", "same-site", "none"])(
    "ends nothing and leads to the home page: %s",
    async (origin) => {
      const response = await leave(queryOf("/about?x=1"), { "sec-fetch-site": origin });

      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe("/");
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(response.headers.get("cache-control")).toBe("no-store");
    },
  );

  it("is no link: the address answers a POST alone", () => {
    expect(HTTP_METHODS.filter((method) => method in route)).toEqual(["POST"]);
  });
});
