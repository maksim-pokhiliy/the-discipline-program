import { beforeEach, describe, expect, it, vi } from "vitest";

import { type LocaleCode, type PublicLocale } from "@repo/contracts/cms/locale";
import { SECTION_DEFAULTS, type SitePageData } from "@repo/contracts/cms/pages";

import { readSite } from "@app/lib/site/server";
import { ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE } from "@app/test/site.fixtures";

const { getSitePage, getEnabledLocales, logLines } = vi.hoisted(() => {
  const logLines: string[] = [];

  const collect = (...values: unknown[]): void => {
    logLines.push(values.map(String).join(" "));
  };

  Object.assign(console, { log: collect, warn: collect, error: collect, debug: collect });

  return {
    logLines,
    getSitePage: vi.fn<(locale: LocaleCode) => Promise<SitePageData>>(),
    getEnabledLocales: vi.fn<() => Promise<PublicLocale[]>>(),
  };
});

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/api-server/cms", () => ({
  cmsLocalePublicApi: { getEnabledLocales },
  cmsPagesPublicApi: { getSitePage },
}));

const LANGUAGES = [ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE];
const FAILURE = new Error("Synthetic read failure");
const DEFAULT_ORIGIN = { text: SECTION_DEFAULTS["site:footer"].originLabel, locale: "en" };
const STORED_ORIGIN = { text: "Зроблено тут.", locale: "uk" };

const UKRAINIAN_PAGE: SitePageData = {
  navigation: null,
  footer: { originLabel: STORED_ORIGIN.text },
  leadForm: null,
  errors: null,
  servedLocales: { navigation: null, footer: "uk", leadForm: null, errors: null },
};

const failureLines = (): string[] =>
  logLines.filter((line) => line.includes("marketing.site.chrome_unavailable"));

beforeEach(() => {
  logLines.length = 0;
  getSitePage.mockReset().mockResolvedValue(UKRAINIAN_PAGE);
  getEnabledLocales.mockReset().mockResolvedValue(LANGUAGES);
});

describe("readSite", () => {
  it("gives the chrome and the languages of the page's language, and logs nothing", async () => {
    const site = await readSite("uk");

    expect(site.locale).toBe("uk");
    expect(site.languages).toEqual(LANGUAGES);
    expect(site.chrome.footer.words.originLabel).toEqual(STORED_ORIGIN);
    expect(getSitePage).toHaveBeenCalledWith("uk");
    expect(failureLines()).toEqual([]);
  });

  it("shows the default words beside the languages when the chrome cannot be read", async () => {
    getSitePage.mockRejectedValue(FAILURE);

    const site = await readSite("en");

    expect(site.chrome.footer.words.originLabel).toEqual(DEFAULT_ORIGIN);
    expect(site.languages).toEqual(LANGUAGES);
    expect(failureLines()).toHaveLength(1);
    expect(failureLines()[0]).toContain('"locale":"en"');
  });

  it("shows the chrome and no languages when the languages cannot be read", async () => {
    getEnabledLocales.mockRejectedValue(FAILURE);

    const site = await readSite("uk");

    expect(site.languages).toEqual([]);
    expect(site.chrome.footer.words.originLabel).toEqual(STORED_ORIGIN);
    expect(failureLines()).toHaveLength(1);
    expect(failureLines()[0]).toContain('"locale":"uk"');
  });

  it("logs one line when neither can be read, and still answers", async () => {
    getSitePage.mockRejectedValue(FAILURE);
    getEnabledLocales.mockRejectedValue(FAILURE);

    const site = await readSite("en");

    expect(site.languages).toEqual([]);
    expect(site.chrome.footer.words.originLabel).toEqual(DEFAULT_ORIGIN);
    expect(failureLines()).toHaveLength(1);
  });
});
