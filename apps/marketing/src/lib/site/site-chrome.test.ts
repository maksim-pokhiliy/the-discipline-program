import { describe, expect, it } from "vitest";

import { SECTION_DEFAULTS, type SitePageData } from "@repo/contracts/cms/pages";

import { resolveSiteChrome } from "@app/lib/site";

const SECTIONS = [
  { part: "navigation", section: "site:navigation" },
  { part: "footer", section: "site:footer" },
  { part: "leadForm", section: "site:leadForm" },
  { part: "errors", section: "site:errors" },
] as const;

const UK_FOOTER = { tagline: "Гасло", subcopy: "Підпис", rightsLabel: "Права" };

const inLocale = (texts: Readonly<Record<string, string>>, locale: string) =>
  Object.fromEntries(Object.entries(texts).map(([word, text]) => [word, { text, locale }]));

const makePage = (overrides: Partial<SitePageData> = {}): SitePageData => ({
  navigation: null,
  footer: null,
  leadForm: null,
  errors: null,
  servedLocales: { navigation: null, footer: null, leadForm: null, errors: null },
  ...overrides,
});

const pageWithUkrainianFooter = (footer: NonNullable<SitePageData["footer"]>): SitePageData =>
  makePage({
    footer,
    servedLocales: { navigation: null, footer: "uk", leadForm: null, errors: null },
  });

describe("resolveSiteChrome", () => {
  it.each(SECTIONS)(
    "shows the English default of every $part word without a page",
    ({ part, section }) => {
      expect(resolveSiteChrome(null)[part]).toStrictEqual({
        locale: "en",
        words: inLocale(SECTION_DEFAULTS[section], "en"),
      });
    },
  );

  it.each(SECTIONS)(
    "shows the English default of every $part word for a null section",
    ({ part, section }) => {
      expect(resolveSiteChrome(makePage())[part]).toStrictEqual({
        locale: "en",
        words: inLocale(SECTION_DEFAULTS[section], "en"),
      });
    },
  );

  it("shows a stored word with the language its section was served in", () => {
    const stored = { ...SECTION_DEFAULTS["site:errors"], homeLabel: "Back home" };
    const { errors } = resolveSiteChrome(
      makePage({
        errors: stored,
        servedLocales: { navigation: null, footer: null, leadForm: null, errors: "en" },
      }),
    );

    expect(errors).toStrictEqual({ locale: "en", words: inLocale(stored, "en") });
  });

  it.each([
    { state: "lacks", footer: UK_FOOTER },
    { state: "holds empty", footer: { ...UK_FOOTER, originLabel: "" } },
    { state: "holds blank", footer: { ...UK_FOOTER, originLabel: " \t" } },
  ])("keeps the origin statement in English when a Ukrainian footer $state it", ({ footer }) => {
    expect(resolveSiteChrome(pageWithUkrainianFooter(footer)).footer).toStrictEqual({
      locale: "uk",
      words: {
        ...inLocale(UK_FOOTER, "uk"),
        originLabel: { text: "Created in Ukraine.", locale: "en" },
      },
    });
  });

  it("keeps its answer when what it was given changes, and never changes the defaults", () => {
    const defaults = structuredClone(SECTION_DEFAULTS);
    const footer = { ...UK_FOOTER };
    const chrome = resolveSiteChrome(pageWithUkrainianFooter(footer));

    footer.tagline = "Changed afterwards";

    expect(chrome.footer.words.tagline).toStrictEqual({ text: "Гасло", locale: "uk" });
    expect(SECTION_DEFAULTS).toStrictEqual(defaults);
  });
});
