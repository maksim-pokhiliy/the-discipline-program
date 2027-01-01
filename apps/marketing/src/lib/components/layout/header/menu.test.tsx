import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MarketingHeader } from "@app/lib/components/layout";
import { type SiteData } from "@app/lib/site";
import { setViewportWidth } from "@app/test/browser";
import { setMockAddress } from "@app/test/mocks";
import { languageOf } from "@app/test/queries";
import { renderOnSite } from "@app/test/render";
import {
  ENGLISH_SITE,
  UKRAINIAN_SITE,
  UKRAINIAN_SITE_IN_ENGLISH_WORDS,
} from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const renderHeaderAt = (address: string, site: SiteData): void => {
  setMockAddress(address);
  renderOnSite(<MarketingHeader />, site);
};

const menuOf = (name: string): { name: string | null; href: string | null }[] =>
  within(screen.getByRole("navigation", { name }))
    .getAllByRole("link")
    .map((link) => ({ name: link.textContent, href: link.getAttribute("href") }));

const currentPagesOf = (name: string): (string | null)[] =>
  within(screen.getByRole("navigation", { name }))
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.textContent);

beforeEach(() => {
  setViewportWidth();
});

describe("the menu of the site", () => {
  it("shows the stored words in today's order and leads to the pages in Ukrainian", () => {
    renderHeaderAt("/uk", UKRAINIAN_SITE);

    expect(menuOf("Меню сайту")).toEqual([
      { name: "Домівка", href: "/uk" },
      { name: "Програми", href: "/uk/storefront" },
      { name: "Про тренера", href: "/uk/about" },
      { name: "Дописи", href: "/blog" },
      { name: "Питання", href: "/uk/faq" },
      { name: "Зв’язок", href: "/uk/contact" },
    ]);
  });

  it("keeps today's addresses in English", () => {
    renderHeaderAt("/", ENGLISH_SITE);

    expect(menuOf("Main")).toEqual([
      { name: "Home", href: "/" },
      { name: "Programs", href: "/storefront" },
      { name: "About", href: "/about" },
      { name: "Blog", href: "/blog" },
      { name: "FAQ", href: "/faq" },
      { name: "Contact", href: "/contact" },
    ]);
  });

  it.each([
    { address: "/uk/about", current: ["Про тренера"] },
    { address: "/uk", current: ["Домівка"] },
    { address: "/uk/storefront?program=x", current: ["Програми"] },
    { address: "/uk/nope", current: [] },
  ])("marks the current page alone on $address", ({ address, current }) => {
    renderHeaderAt(address, UKRAINIAN_SITE);

    expect(currentPagesOf("Меню сайту")).toEqual(current);
  });

  it.each([
    { address: "/uk/about", site: UKRAINIAN_SITE, home: "/uk" },
    { address: "/about", site: ENGLISH_SITE, home: "/" },
  ])("leads from the logo to the home of the language on $address", ({ address, site, home }) => {
    renderHeaderAt(address, site);

    expect(screen.getByRole("link", { name: "The Discipline Program" })).toHaveAttribute(
      "href",
      home,
    );
  });
});

describe("the language of the header", () => {
  it("is marked on a Ukrainian page when the menu is served in English", () => {
    renderHeaderAt("/uk", UKRAINIAN_SITE_IN_ENGLISH_WORDS);

    expect(languageOf(screen.getByRole("banner"))).toBe("en");
    expect(languageOf(screen.getByRole("link", { name: "Programs" }))).toBe("en");
  });

  it.each([
    { title: "a Ukrainian menu on a Ukrainian page", site: UKRAINIAN_SITE, link: "Програми" },
    { title: "an English menu on an English page", site: ENGLISH_SITE, link: "Programs" },
  ])("is not marked for $title", ({ site, link }) => {
    renderHeaderAt("/", site);

    expect(languageOf(screen.getByRole("link", { name: link }))).toBeNull();
    expect(languageOf(screen.getByRole("banner"))).toBeNull();
  });
});
