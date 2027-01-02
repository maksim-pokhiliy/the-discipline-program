import { screen, within } from "@testing-library/react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type LocaleCode, type PublicLocale } from "@repo/contracts/cms/locale";
import { type SitePageData } from "@repo/contracts/cms/pages";

import EnglishLayout from "@app/app/(en)/layout";
import LocalizedLayout from "@app/app/[locale]/layout";
import { clearCookies } from "@app/test/cookies";
import { setMockAddress } from "@app/test/mocks";
import { openPreviewOf } from "@app/test/preview";
import { ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE } from "@app/test/site.fixtures";

type PreviewCatalog = { languages: PublicLocale[]; previewed: PublicLocale | null };

const { getCatalog, getSitePage } = vi.hoisted(() => ({
  getCatalog: vi.fn<(code: LocaleCode) => Promise<PreviewCatalog>>(),
  getSitePage: vi.fn<(locale: LocaleCode) => Promise<SitePageData>>(),
}));

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/mui/fonts", () => ({ fontVariables: "fonts" }));
vi.mock("@repo/api-server/cms", () => ({
  cmsLocalePublicApi: { getEnabledLocales: async () => [ENGLISH_LANGUAGE] },
  cmsLocalePreviewApi: { getCatalog },
  cmsPagesPublicApi: { getSitePage },
  cmsPagesPreviewApi: { getSitePage },
}));
vi.mock("next/navigation", async (importActual) => ({
  ...(await importActual<object>()),
  ...(await import("@app/test/mocks")).buildNextNavigationMock(),
}));

const SITE_PAGE: SitePageData = {
  navigation: null,
  footer: null,
  leadForm: null,
  errors: null,
  servedLocales: { navigation: null, footer: null, leadForm: null, errors: null },
};
const LANGUAGES = [ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE];
const WITHOUT_A_LOOK = ["STYLE", "SCRIPT", "LINK"];
const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex]";
const CONTENT = "The content of the page";

const openPage = async (address: string, locale?: string): Promise<void> => {
  setMockAddress(address);

  const layout =
    locale === undefined ? (
      <EnglishLayout>{CONTENT}</EnglishLayout>
    ) : (
      <LocalizedLayout params={Promise.resolve({ locale })}>{CONTENT}</LocalizedLayout>
    );
  const html = await new Response(await renderToReadableStream(layout)).text();
  const page = new DOMParser().parseFromString(html, "text/html");

  page.documentElement.getAttributeNames().forEach((name) => {
    document.documentElement.setAttribute(name, page.documentElement.getAttribute(name) ?? "");
  });
  document.body.innerHTML = page.body.innerHTML;
};

const readStrip = (): HTMLElement => screen.getByRole("region", { name: "Language preview" });

const standsBefore = (strip: HTMLElement): Element[] =>
  [...document.body.querySelectorAll("*")].filter(
    (element) =>
      !WITHOUT_A_LOOK.includes(element.tagName) &&
      !element.contains(strip) &&
      (element.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  );

const exitAddress = (): URL | null => {
  const form = readStrip().querySelector("form");

  return form === null ? null : new URL(form.getAttribute("action") ?? "", "https://site.test");
};

beforeEach(() => {
  clearCookies();
  getSitePage.mockReset().mockResolvedValue(SITE_PAGE);
  getCatalog.mockReset().mockResolvedValue({ languages: LANGUAGES, previewed: UKRAINIAN_LANGUAGE });
});

afterEach(() => {
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("lang");
  document.documentElement.removeAttribute("style");
});

describe("the server's page while a language is previewed", () => {
  it.each([
    { address: "/uk/about", locale: "uk", language: "uk" },
    { address: "/about", locale: undefined, language: "en" },
  ])("starts with the strip, in English, at $address", async ({ address, locale, language }) => {
    openPreviewOf("uk");
    await openPage(address, locale);

    const strip = readStrip();

    expect(strip).toHaveAttribute("lang", "en");
    expect(
      within(strip).getByText("Ukrainian is not public yet. Only you can see it."),
    ).toBeInTheDocument();
    expect(within(strip).getByText("Preview")).toBeInTheDocument();
    expect(standsBefore(strip)).toEqual([]);
    expect(document.documentElement).toHaveAttribute("lang", language);
    expect(document.getElementById("main-content")).toHaveTextContent(CONTENT);
    expect(screen.getByRole("banner")).toBeInTheDocument();
  });

  it("gives the keyboard the exit first and the skip link second", async () => {
    openPreviewOf("uk");
    await openPage("/uk/about", "uk");

    const [first, second] = document.body.querySelectorAll(FOCUSABLE);

    expect(first).toBe(within(readStrip()).getByRole("button", { name: "Exit preview" }));
    expect(second).toHaveAttribute("href", "#main-content");
  });

  it.each([
    { address: "/uk/about?x=1", locale: "uk", to: "/about?x=1" },
    { address: "/uk", locale: "uk", to: "/" },
    { address: "/uk/nope", locale: "uk", to: "/" },
    { address: "/about?x=1", locale: undefined, to: "/about?x=1" },
    { address: "/blog", locale: undefined, to: "/blog" },
    { address: "/blog/x", locale: undefined, to: "/blog/x" },
    { address: "/nope", locale: undefined, to: "/nope" },
  ])("posts the exit from $address to $to, without a script", async ({ address, locale, to }) => {
    openPreviewOf("uk");
    await openPage(address, locale);

    const strip = readStrip();
    const button = within(strip).getByRole("button", { name: "Exit preview" });

    expect(exitAddress()?.pathname).toBe("/api/preview/exit");
    expect([...(exitAddress()?.searchParams ?? [])]).toEqual([["to", to]]);
    expect(strip.querySelector("form")).toHaveProperty("method", "post");
    expect(button).toHaveAttribute("type", "submit");
    expect(button).toHaveProperty("form", strip.querySelector("form"));
  });

  it.each([
    ["was switched on", LANGUAGES],
    ["was deleted", [ENGLISH_LANGUAGE]],
  ])("has no strip once the language %s", async (_name, languages) => {
    getCatalog.mockResolvedValue({ languages, previewed: null });
    openPreviewOf("uk");
    await openPage("/about");

    expect(document.getElementById("main-content")).toHaveTextContent(CONTENT);
    expect(screen.queryByRole("region", { name: "Language preview" })).toBeNull();
    expect(document.querySelector("form")).toBeNull();
  });
});

describe("the server's page for a visitor", () => {
  it.each([
    { address: "/about", locale: undefined },
    { address: "/uk/about", locale: "uk" },
  ])("has no strip and no node more than before at $address", async ({ address, locale }) => {
    await openPage(address, locale);

    expect([...document.body.children].map(({ tagName }) => tagName)).toEqual([
      "DIV",
      "HEADER",
      "MAIN",
      "HR",
      "FOOTER",
    ]);
    expect(document.body.firstElementChild?.innerHTML).toContain('href="#main-content"');
    expect(screen.queryByRole("region", { name: "Language preview" })).toBeNull();
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(document.querySelector("form")).toBeNull();
    expect(document.documentElement).not.toHaveAttribute("style");
  });
});
