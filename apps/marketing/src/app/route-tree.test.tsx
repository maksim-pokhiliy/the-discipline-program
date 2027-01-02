import { type ReactNode } from "react";

import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type LocaleCode, type PublicLocale } from "@repo/contracts/cms/locale";
import { SECTION_DEFAULTS, type SitePageData } from "@repo/contracts/cms/pages";

import EnglishLayout, * as englishTree from "@app/app/(en)/layout";
import { generateMetadata as englishNotFoundMetadata } from "@app/app/(en)/not-found";
import AboutPage from "@app/app/[locale]/(site)/(pages)/about/page";
import ContactPage from "@app/app/[locale]/(site)/(pages)/contact/page";
import FaqPage from "@app/app/[locale]/(site)/(pages)/faq/page";
import HomePage from "@app/app/[locale]/(site)/(pages)/page";
import StorefrontPage from "@app/app/[locale]/(site)/(pages)/storefront/page";
import UnknownAddressPage, {
  generateMetadata as unknownAddressMetadata,
} from "@app/app/[locale]/(site)/[...rest]/page";
import LocaleGuard from "@app/app/[locale]/(site)/layout";
import LocalizedLayout, * as localizedTree from "@app/app/[locale]/layout";
import { generateMetadata as localizedNotFoundMetadata } from "@app/app/[locale]/not-found";
import { failureOf, isNotFoundSignal } from "@app/test/next-signals";
import { ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE } from "@app/test/site.fixtures";

const { getSitePage, getEnabledLocales } = vi.hoisted(() => ({
  getSitePage: vi.fn<(locale: LocaleCode) => Promise<SitePageData>>(),
  getEnabledLocales: vi.fn<() => Promise<PublicLocale[]>>(),
}));

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/mui/fonts", () => ({ fontVariables: "fonts" }));
vi.mock("@repo/api-server/cms", () => ({
  cmsLocalePublicApi: { getEnabledLocales },
  cmsPagesPublicApi: { getSitePage },
}));
vi.mock("next/navigation", async (importActual) => ({
  ...(await importActual<object>()),
  ...(await import("@app/test/mocks")).buildNextNavigationMock(),
}));

const REFUSED = ["pl", "en", "UK"];
const UKRAINIAN_TITLE = "Такої сторінки немає";

const at = (locale: string) => ({ params: Promise.resolve({ locale }) });

const pageOf = (locale: LocaleCode): SitePageData => ({
  navigation: null,
  footer: null,
  leadForm: null,
  errors: locale === "uk" ? { notFoundTitle: UKRAINIAN_TITLE } : null,
  servedLocales: {
    navigation: null,
    footer: null,
    leadForm: null,
    errors: locale === "uk" ? "uk" : null,
  },
});

const languageOfDocument = async (document: ReactNode): Promise<string | undefined> => {
  const html = await new Response(await renderToReadableStream(document)).text();

  return /<html lang="(?<lang>[^"]*)"/.exec(html)?.groups?.lang;
};

const expectNotFound = async (operation: () => Promise<unknown>): Promise<void> => {
  const failure = await failureOf(operation);

  expect(isNotFoundSignal(failure), String(failure)).toBe(true);
};

beforeEach(() => {
  getSitePage.mockReset().mockImplementation(async (locale) => pageOf(locale));
  getEnabledLocales.mockReset().mockResolvedValue([ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE]);
});

describe("an address of a language that is not served", () => {
  it.each(REFUSED)("is refused by the layout above the loading state: %s", async (segment) => {
    await expectNotFound(() => LocaleGuard({ ...at(segment), children: "page" }));
  });

  it("passes the layout when the language is enabled", async () => {
    await expect(LocaleGuard({ ...at("uk"), children: "page" })).resolves.toBe("page");
  });

  it.each([
    { page: "home", Page: HomePage },
    { page: "storefront", Page: StorefrontPage },
    { page: "about", Page: AboutPage },
    { page: "contact", Page: ContactPage },
    { page: "faq", Page: FaqPage },
  ])("is refused by the page $page itself", async ({ Page }) => {
    await expectNotFound(() => Page(at("pl")));
  });
});

describe("an address no page owns", () => {
  it("is not found, in the page and in its metadata", async () => {
    await expectNotFound(async () => UnknownAddressPage());
    await expectNotFound(async () => unknownAddressMetadata());
  });
});

describe("the language of the document", () => {
  it("is English in the English tree", async () => {
    expect(await languageOfDocument(<EnglishLayout>page</EnglishLayout>)).toBe("en");
  });

  it.each([
    { segment: "uk", language: "uk" },
    { segment: "pl", language: "en" },
  ])("is $language at /$segment", async ({ segment, language }) => {
    expect(await languageOfDocument(<LocalizedLayout {...at(segment)}>page</LocalizedLayout>)).toBe(
      language,
    );
  });
});

describe("the title of a 404", () => {
  const ENGLISH_TITLE = SECTION_DEFAULTS["site:errors"].notFoundTitle;

  it("is the English word in the English tree", async () => {
    expect(await englishNotFoundMetadata()).toMatchObject({
      title: `${ENGLISH_TITLE} — The Discipline Program`,
    });
  });

  it.each([
    { segment: "uk", title: UKRAINIAN_TITLE },
    { segment: "pl", title: ENGLISH_TITLE },
  ])("is the word of the language of /$segment", async ({ segment, title }) => {
    expect(await localizedNotFoundMetadata(at(segment))).toMatchObject({
      title: `${title} — The Discipline Program`,
    });
  });
});

describe("the two root layouts", () => {
  it.each([
    { tree: "English", layout: englishTree },
    { tree: "localized", layout: localizedTree },
  ])("are rendered for each request: $tree", ({ layout }) => {
    expect(layout.dynamic).toBe("force-dynamic");
  });
});
