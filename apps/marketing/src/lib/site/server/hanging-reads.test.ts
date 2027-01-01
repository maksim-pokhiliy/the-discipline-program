import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type LocaleCode, type PublicLocale } from "@repo/contracts/cms/locale";
import {
  type HomePageData,
  PageSlug,
  type PublicPageSlug,
  SECTION_DEFAULTS,
  type SitePageData,
} from "@repo/contracts/cms/pages";
import { logger } from "@repo/shared";

import { readPageSeo, readSite, requirePageLocale, resolvePageLocale } from "@app/lib/site/server";
import { failureOf, isNotFoundSignal } from "@app/test/next-signals";
import { ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE } from "@app/test/site.fixtures";

const { getSitePage, getEnabledLocales, getPageSeo } = vi.hoisted(() => ({
  getSitePage: vi.fn<(locale: LocaleCode) => Promise<SitePageData>>(),
  getEnabledLocales: vi.fn<() => Promise<PublicLocale[]>>(),
  getPageSeo: vi.fn<(slug: PublicPageSlug, locale: LocaleCode) => Promise<HomePageData["seo"]>>(),
}));

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/api-server/cms", () => ({
  cmsLocalePublicApi: { getEnabledLocales },
  cmsPagesPublicApi: { getSitePage, getPageSeo },
}));

const LIMIT_MS = 5_000;
const LANGUAGES = [ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE];
const STORED_ORIGIN = { text: "Made here.", locale: "en" };
const DEFAULT_ORIGIN = { text: SECTION_DEFAULTS["site:footer"].originLabel, locale: "en" };

const ENGLISH_PAGE: SitePageData = {
  navigation: null,
  footer: { originLabel: STORED_ORIGIN.text },
  leadForm: null,
  errors: null,
  servedLocales: { navigation: null, footer: "en", leadForm: null, errors: null },
};

const STORED_SEO = { title: "Stored title", description: "Stored" };

const hang = (): Promise<never> => new Promise(() => undefined);

const answerAfter =
  <TValue>(delayMs: number, value: TValue) =>
  (): Promise<TValue> =>
    new Promise((resolve) => setTimeout(() => resolve(value), delayMs));

const stateAfter = async (read: Promise<unknown>, ms: number): Promise<string> => {
  let state = "waiting";

  read.then(
    () => (state = "answered"),
    () => (state = "failed"),
  );
  await vi.advanceTimersByTimeAsync(ms);

  return state;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(logger, "error").mockImplementation(() => undefined);
  vi.spyOn(logger, "warn").mockImplementation(() => undefined);
  getSitePage.mockReset().mockResolvedValue(ENGLISH_PAGE);
  getEnabledLocales.mockReset().mockResolvedValue(LANGUAGES);
  getPageSeo.mockReset().mockResolvedValue(STORED_SEO);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the chrome while the database hangs", () => {
  it("is the English defaults with no languages and one line in the log after 5 seconds", async () => {
    getSitePage.mockImplementation(hang);
    getEnabledLocales.mockImplementation(hang);

    const read = readSite("en");

    expect(await stateAfter(read, LIMIT_MS - 1)).toBe("waiting");
    expect(await stateAfter(read, 1)).toBe("answered");

    const site = await read;

    expect(site.languages).toEqual([]);
    expect(site.chrome.footer.words.originLabel).toEqual(DEFAULT_ORIGIN);
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it("keeps the words when the list of languages alone hangs", async () => {
    getEnabledLocales.mockImplementation(hang);

    const read = readSite("en");

    await vi.advanceTimersByTimeAsync(LIMIT_MS);

    expect((await read).chrome.footer.words.originLabel).toEqual(STORED_ORIGIN);
    expect((await read).languages).toEqual([]);
  });

  it("is the stored one when the database wakes up within the limit", async () => {
    getSitePage.mockImplementation(answerAfter(LIMIT_MS - 1, ENGLISH_PAGE));

    const read = readSite("en");

    await vi.advanceTimersByTimeAsync(LIMIT_MS - 1);

    expect((await read).chrome.footer.words.originLabel).toEqual(STORED_ORIGIN);
    expect(logger.error).not.toHaveBeenCalled();
  });
});

describe("the language of an address while the catalog hangs", () => {
  it("is an error after 5 seconds and not a not-found", async () => {
    getEnabledLocales.mockImplementation(hang);

    const failure = failureOf(() => requirePageLocale("uk"));

    expect(await stateAfter(failure, LIMIT_MS - 1)).toBe("waiting");
    await vi.advanceTimersByTimeAsync(1);

    expect(await failure).toBeInstanceOf(Error);
    expect(isNotFoundSignal(await failure)).toBe(false);
  });

  it("is English for the layout after 5 seconds", async () => {
    getEnabledLocales.mockImplementation(hang);

    const locale = resolvePageLocale("uk");

    await vi.advanceTimersByTimeAsync(LIMIT_MS);

    await expect(locale).resolves.toBe("en");
  });
});

describe("the seo section of a page while the database hangs", () => {
  it("is given up after 5 seconds with one line in the log that names the page and the language", async () => {
    getPageSeo.mockImplementation(hang);

    const read = readPageSeo(PageSlug.ABOUT, "uk");

    expect(await stateAfter(read, LIMIT_MS - 1)).toBe("waiting");
    expect(await stateAfter(read, 1)).toBe("answered");
    expect(await read).toBeNull();
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      "marketing.page.seo_unavailable",
      expect.objectContaining({ slug: PageSlug.ABOUT, locale: "uk" }),
    );
  });

  it("is the stored one when the database wakes up within the limit", async () => {
    getPageSeo.mockImplementation(answerAfter(LIMIT_MS - 1, STORED_SEO));

    const read = readPageSeo(PageSlug.ABOUT, "uk");

    await vi.advanceTimersByTimeAsync(LIMIT_MS - 1);

    expect(await read).toEqual(STORED_SEO);
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

describe("the limit of a read", () => {
  it("leaves no timer behind once the reads have answered or failed", async () => {
    await readSite("en");
    getEnabledLocales.mockRejectedValue(new Error("Synthetic read failure"));
    await readSite("en");
    await readPageSeo(PageSlug.ABOUT, "en");
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(0);
  });
});
