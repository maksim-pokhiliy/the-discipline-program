import { type ReactElement } from "react";

import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type SiteData } from "@app/lib/site";
import { FaqPageContent } from "@app/modules/faq";
import { HomePageContent } from "@app/modules/home";
import { setMockAddress } from "@app/test/mocks";
import { buildFaqPage, buildHomePage } from "@app/test/page-data.fixtures";
import { renderOnSite } from "@app/test/render";
import { ENGLISH_SITE, UKRAINIAN_SITE } from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const EXTERNAL = "https://elsewhere.test/storefront";

const heroWith = (buttonHref: string, locale: "en" | "uk"): ReactElement => (
  <FaqPageContent
    data={{
      ...buildFaqPage(locale),
      hero: { title: "Питання", buttonText: "Перейти", buttonHref },
      cta: null,
    }}
    locale={locale}
  />
);

const ctaWith = (buttonHref: string, locale: "en" | "uk"): ReactElement => (
  <FaqPageContent
    data={{
      ...buildFaqPage(locale),
      hero: null,
      cta: { title: "Не знайшов", buttonText: "Перейти", buttonHref },
    }}
    locale={locale}
  />
);

const previewWith = (buttonHref: string, locale: "en" | "uk"): ReactElement => (
  <HomePageContent
    data={{
      ...buildHomePage(locale),
      hero: null,
      contact: null,
      storefront: { title: "Програми на головній", buttonText: "Перейти", buttonHref },
    }}
    locale={locale}
  />
);

const addressOfButton = (ui: ReactElement, site: SiteData): string | null => {
  renderOnSite(ui, site);

  return screen.getByRole("link", { name: "Перейти" }).getAttribute("href");
};

beforeEach(() => {
  setMockAddress("/uk/faq");
});

describe.each([
  { place: "a hero", content: heroWith },
  { place: "a call to action", content: ctaWith },
  { place: "the programs preview", content: previewWith },
])("the button of $place", ({ content }) => {
  it("leads to the Ukrainian page from a Ukrainian one", () => {
    expect(addressOfButton(content("/storefront", "uk"), UKRAINIAN_SITE)).toBe("/uk/storefront");
  });

  it("leads where it is stored in English", () => {
    expect(addressOfButton(content("/storefront", "en"), ENGLISH_SITE)).toBe("/storefront");
  });

  it("keeps the address of another site", () => {
    expect(addressOfButton(content(EXTERNAL, "uk"), UKRAINIAN_SITE)).toBe(EXTERNAL);
  });
});
