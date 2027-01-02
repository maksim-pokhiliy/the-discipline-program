import { type ReactElement } from "react";

import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type LocaleCode } from "@repo/contracts/cms/locale";

import { AboutPageContent } from "@app/modules/about";
import { ContactPageContent } from "@app/modules/contact";
import { FaqPageContent } from "@app/modules/faq";
import { HomePageContent } from "@app/modules/home";
import { StorefrontProgramsPageContent } from "@app/modules/storefront";
import { setMockAddress } from "@app/test/mocks";
import {
  buildAboutPage,
  buildContactPage,
  buildFaqPage,
  buildHomePage,
  buildStorefrontPage,
  subtitleOf,
} from "@app/test/page-data.fixtures";
import { languageOf, languagesIn } from "@app/test/queries";
import { renderOnSite } from "@app/test/render";
import { ENGLISH_SITE, UKRAINIAN_SITE } from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

type PageCase = {
  name: string;
  sections: readonly string[];
  content: (servedLocale: LocaleCode, locale: LocaleCode) => ReactElement;
  halfTranslated: ReactElement;
  english: string;
  ukrainian: string;
};

const PAGES: PageCase[] = [
  {
    name: "home",
    sections: ["Вітання", "Чому ми", "Програми на головній", "Відгуки", "Напиши нам"],
    content: (servedLocale, locale) => (
      <HomePageContent data={buildHomePage(servedLocale)} locale={locale} />
    ),
    halfTranslated: (
      <HomePageContent
        data={{
          ...buildHomePage("uk"),
          servedLocales: { ...buildHomePage("uk").servedLocales, whyChoose: "en" },
        }}
        locale="uk"
      />
    ),
    english: "Чому ми",
    ukrainian: "Відгуки",
  },
  {
    name: "storefront",
    sections: ["Програми", "Усі програми", "Є питання"],
    content: (servedLocale, locale) => (
      <StorefrontProgramsPageContent data={buildStorefrontPage(servedLocale)} locale={locale} />
    ),
    halfTranslated: (
      <StorefrontProgramsPageContent
        data={{
          ...buildStorefrontPage("uk"),
          servedLocales: { ...buildStorefrontPage("uk").servedLocales, hero: "en" },
        }}
        locale="uk"
      />
    ),
    english: "Програми",
    ukrainian: "Усі програми",
  },
  {
    name: "about",
    sections: ["Про тренера", "Шлях", "Освіта", "Особисте", "Почнімо"],
    content: (servedLocale, locale) => (
      <AboutPageContent data={buildAboutPage(servedLocale)} locale={locale} />
    ),
    halfTranslated: (
      <AboutPageContent
        data={{
          ...buildAboutPage("uk"),
          servedLocales: { ...buildAboutPage("uk").servedLocales, journey: "en" },
        }}
        locale="uk"
      />
    ),
    english: "Шлях",
    ukrainian: "Освіта",
  },
  {
    name: "contact",
    sections: ["Зв’язок", "Напиши тренеру"],
    content: (servedLocale, locale) => (
      <ContactPageContent data={buildContactPage(servedLocale)} locale={locale} />
    ),
    halfTranslated: (
      <ContactPageContent
        data={{
          ...buildContactPage("uk"),
          servedLocales: { ...buildContactPage("uk").servedLocales, hero: "en" },
        }}
        locale="uk"
      />
    ),
    english: "Зв’язок",
    ukrainian: "Напиши тренеру",
  },
  {
    name: "faq",
    sections: ["Питання", "Відповіді", "Не знайшов"],
    content: (servedLocale, locale) => (
      <FaqPageContent data={buildFaqPage(servedLocale)} locale={locale} />
    ),
    halfTranslated: (
      <FaqPageContent
        data={{
          ...buildFaqPage("uk"),
          servedLocales: { ...buildFaqPage("uk").servedLocales, content: "en" },
        }}
        locale="uk"
      />
    ),
    english: "Відповіді",
    ukrainian: "Не знайшов",
  },
];

const sectionHeading = (title: string): HTMLElement => screen.getByRole("heading", { name: title });

const markedRootOf = (title: string): Element | null => sectionHeading(title).closest("[lang]");

beforeEach(() => {
  setMockAddress("/uk");
});

describe.each(PAGES)(
  "the sections of the $name page",
  ({ sections, content, halfTranslated, english, ukrainian }) => {
    it("are marked as English where a Ukrainian page is served in English", () => {
      renderOnSite(content("en", "uk"), UKRAINIAN_SITE);

      sections.forEach((title) => {
        expect(languageOf(sectionHeading(title))).toBe("en");
        expect(markedRootOf(title)).toHaveTextContent(subtitleOf(title));
      });
      expect(new Set(sections.map(markedRootOf)).size).toBe(sections.length);
    });

    it("are marked one by one on a page translated in part", () => {
      renderOnSite(halfTranslated, UKRAINIAN_SITE);

      expect(languageOf(sectionHeading(english))).toBe("en");
      expect(languageOf(sectionHeading(ukrainian))).toBeNull();
    });

    it("carry no mark when they are in the language of the page", () => {
      const translated = renderOnSite(content("uk", "uk"), UKRAINIAN_SITE);

      expect(screen.getByRole("heading", { name: ukrainian })).toBeInTheDocument();
      expect(languagesIn(translated.container)).toEqual([]);
      translated.unmount();

      const original = renderOnSite(content("en", "en"), ENGLISH_SITE);

      expect(screen.getByRole("heading", { name: ukrainian })).toBeInTheDocument();
      expect(languagesIn(original.container)).toEqual([]);
    });
  },
);
