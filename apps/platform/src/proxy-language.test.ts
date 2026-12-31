import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Auth from "@repo/auth";
import { createLogoutHandler } from "@repo/auth";
import { UserRole } from "@repo/contracts/iam/auth";

import { readPageLanguage } from "@app/lib/server/page-language";
import { askProxy, cookieOf, ORIGIN } from "@app/test/proxy-requests";
import { LANGUAGE_COOKIE, rememberLanguage, resetSignInMocks } from "@app/test/sign-in-mocks";

const { getToken } = vi.hoisted(() => ({ getToken: vi.fn<() => Promise<unknown>>() }));

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("@repo/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof Auth>()),
  getToken,
}));

const YEAR_SECONDS = 365 * 24 * 60 * 60;
const LANGUAGES = ["uk", "en"];
const PAGES = ["/login", "/forgot-password", "/invite/a-token", "/reset-password/a-token"];
const NOT_A_LANGUAGE = ["", "?lang=", "?lang=UK", "?lang=xx", "?lang=pl", "?lang=constructor"];
const CSP = "content-security-policy";

const chosenBy = (response: Response): string | null =>
  cookieOf(response, LANGUAGE_COOKIE)?.value ?? null;

const placeOf = (response: Response): string | null => {
  const location = response.headers.get("location");

  return location === null ? null : location.replace(ORIGIN, "");
};

beforeEach(() => {
  resetSignInMocks();
  getToken.mockReset().mockResolvedValue({ role: UserRole.ATHLETE });
});

describe("the way to the sign-in", () => {
  it.each(LANGUAGES)("names the language of the address that was turned away: %s", async (lang) => {
    const response = await askProxy(`/athlete/profile?from=letter&lang=${lang}&page=2`);

    expect(placeOf(response)).toBe(`/login?callbackUrl=%2Fathlete%2Fprofile&lang=${lang}`);
    expect(chosenBy(response)).toBe(lang);
    expect(response.headers.has(CSP)).toBe(true);
  });

  it("names it when the session cannot be read or is over", async () => {
    getToken.mockResolvedValue(null);

    expect(placeOf(await askProxy("/athlete?lang=uk", { hasSession: true }))).toBe(
      "/login?callbackUrl=%2Fathlete&lang=uk",
    );

    getToken.mockRejectedValue(new Error("A broken session"));

    expect(placeOf(await askProxy("/athlete?lang=en", { hasSession: true }))).toBe(
      "/login?callbackUrl=%2Fathlete&lang=en",
    );
  });

  it("names it to a role without a home here, which gets no way back", async () => {
    getToken.mockResolvedValue({ role: UserRole.ADMIN });

    const response = await askProxy("/athlete?lang=en", { hasSession: true });

    expect(placeOf(response)).toBe("/login?lang=en");
    expect(chosenBy(response)).toBe("en");
  });

  it("looks at the first language only when the address repeats it", async () => {
    const first = await askProxy("/athlete?lang=en&lang=uk");

    expect(placeOf(first)).toBe("/login?callbackUrl=%2Fathlete&lang=en");
    expect(chosenBy(first)).toBe("en");

    const none = await askProxy("/athlete?lang=xx&lang=uk");

    expect(placeOf(none)).toBe("/login?callbackUrl=%2Fathlete");
    expect(chosenBy(none)).toBeNull();
  });

  it.each(NOT_A_LANGUAGE)("is today's for an address with %j", async (query) => {
    const response = await askProxy(`/athlete/profile${query}`);

    expect(placeOf(response)).toBe("/login?callbackUrl=%2Fathlete%2Fprofile");
    expect(chosenBy(response)).toBeNull();
    expect(response.headers.has(CSP)).toBe(true);
  });
});

describe("the choice of a language", () => {
  it.each(PAGES)("is remembered for a year when %s names one", async (page) => {
    const response = await askProxy(`${page}?lang=en&email=anna%40orders.test`);
    const cookie = cookieOf(response, LANGUAGE_COOKIE);

    expect(cookie?.value).toBe("en");
    expect(cookie?.attributes).toMatchObject({
      path: "/",
      "max-age": String(YEAR_SECONDS),
      samesite: "lax",
    });
    expect(cookie?.attributes).toHaveProperty("httponly");
    expect(cookie?.attributes).toHaveProperty("secure");
    expect(placeOf(response)).toBeNull();
    expect(response.headers.has(CSP)).toBe(true);
  });

  it("is not marked as secure when the page came by http", async () => {
    const response = await askProxy("/login?lang=uk", { origin: "http://localhost:4711" });
    const cookie = cookieOf(response, LANGUAGE_COOKIE);

    expect(cookie?.value).toBe("uk");
    expect(cookie?.attributes).not.toHaveProperty("secure");
  });

  it("is remembered from a link of a letter by a person who is signed in", async () => {
    expect(chosenBy(await askProxy("/invite/a-token?lang=uk", { hasSession: true }))).toBe("uk");
  });

  it("is the first value when the address repeats it", async () => {
    expect(chosenBy(await askProxy("/login?lang=en&lang=uk"))).toBe("en");
    expect(chosenBy(await askProxy("/login?lang=xx&lang=uk"))).toBeNull();
  });

  it("is made by a load of a page and not by a request beside it", async () => {
    const choiceWith = async (headers: Record<string, string>) =>
      chosenBy(await askProxy("/login?lang=en", { headers }));

    expect(await choiceWith({ "sec-fetch-dest": "document" })).toBe("en");
    expect(await choiceWith({})).toBe("en");
    expect(await choiceWith({ "sec-fetch-dest": "empty" })).toBeNull();
    expect(await choiceWith({ "sec-fetch-dest": "iframe" })).toBeNull();
    expect(
      await choiceWith({ "sec-fetch-dest": "document", "sec-purpose": "prefetch" }),
    ).toBeNull();
    expect(
      await choiceWith({ "sec-fetch-dest": "document", "sec-purpose": "prefetch;prerender" }),
    ).toBeNull();
  });

  it("is not made by a request beside a page that is led to the sign-in", async () => {
    const response = await askProxy("/athlete?lang=en", { headers: { "sec-fetch-dest": "empty" } });

    expect(placeOf(response)).toBe("/login?callbackUrl=%2Fathlete&lang=en");
    expect(chosenBy(response)).toBeNull();
  });

  it("outlives a sign-in and a sign-out", async () => {
    const chosen = cookieOf(await askProxy("/login?lang=en"), LANGUAGE_COOKIE);
    const signOut = createLogoutHandler({
      getSession: async () => null,
      incrementTokenVersion: async () => undefined,
    });

    expect(chosen?.value).toBe("en");

    const cabinet = await askProxy("/athlete", { hasSession: true });
    const signedOut = await signOut(new Request(`${ORIGIN}/api/auth/logout`));

    expect(cookieOf(cabinet, LANGUAGE_COOKIE)).toBeNull();
    expect(cookieOf(signedOut, LANGUAGE_COOKIE)).toBeNull();

    rememberLanguage(chosen?.value ?? null);

    expect(await readPageLanguage(Promise.resolve({}))).toEqual({ code: "en", tag: "en-GB" });
  });
});

describe("an address that does not choose", () => {
  it.each(NOT_A_LANGUAGE)("is the sign-in with %j", async (query) => {
    const response = await askProxy(`/login${query}`);

    expect(chosenBy(response)).toBeNull();
    expect(placeOf(response)).toBeNull();
  });

  it("is a page of the cabinet", async () => {
    const response = await askProxy("/athlete/profile?lang=uk", { hasSession: true });

    expect(placeOf(response)).toBeNull();
    expect(chosenBy(response)).toBeNull();
  });

  it.each(["/login?lang=uk", "/?lang=uk", "/coach?lang=uk"])(
    "is %s of an athlete who is led home, as today",
    async (address) => {
      const response = await askProxy(address, { hasSession: true });

      expect(placeOf(response)).toBe("/athlete");
      expect(chosenBy(response)).toBeNull();
      expect(response.headers.has(CSP)).toBe(true);
    },
  );
});
