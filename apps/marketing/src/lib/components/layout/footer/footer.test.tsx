import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Footer } from "@app/lib/components/layout";
import { type SiteData } from "@app/lib/site";
import { setMockAddress } from "@app/test/mocks";
import { languageOf, languagesIn } from "@app/test/queries";
import { renderOnSite } from "@app/test/render";
import {
  ENGLISH_SITE,
  inEnglish,
  UKRAINIAN_CHROME,
  UKRAINIAN_SITE,
  UKRAINIAN_SITE_IN_ENGLISH_WORDS,
} from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const ORIGIN = "Created in Ukraine.";

const SITE_WITHOUT_STORED_ORIGIN: SiteData = {
  ...UKRAINIAN_SITE,
  chrome: {
    ...UKRAINIAN_CHROME,
    footer: {
      ...UKRAINIAN_CHROME.footer,
      words: { ...UKRAINIAN_CHROME.footer.words, originLabel: inEnglish(ORIGIN) },
    },
  },
};

const footer = (): HTMLElement => screen.getByRole("contentinfo");

beforeEach(() => {
  setMockAddress("/uk");
});

describe("the footer", () => {
  it.each([
    { site: UKRAINIAN_SITE, words: "Права захищено. Зроблено в Україні.", page: "Ukrainian" },
    { site: ENGLISH_SITE, words: "All rights reserved. Created in Ukraine.", page: "English" },
  ])("ends its first line with the rights and the origin on the $page page", ({ site, words }) => {
    renderOnSite(<Footer />, site);

    expect(footer()).toHaveTextContent(
      `© ${new Date().getFullYear()} The Discipline Program. ${words}`,
    );
  });

  it("keeps the origin together in an element of its own", () => {
    renderOnSite(<Footer />, UKRAINIAN_SITE);

    expect(screen.getByText("Зроблено в Україні.")).toHaveStyle({ whiteSpace: "nowrap" });
  });

  it("shows the default origin, marked as English, beside Ukrainian words", () => {
    renderOnSite(<Footer />, SITE_WITHOUT_STORED_ORIGIN);

    const origin = screen.getByText(ORIGIN);

    expect(languageOf(origin)).toBe("en");
    expect(origin).toHaveStyle({ whiteSpace: "nowrap" });
    expect(languageOf(screen.getByText("Гасло сайту"))).toBeNull();
    expect(footer()).toHaveTextContent(
      `© ${new Date().getFullYear()} The Discipline Program. Права захищено. ${ORIGIN}`,
    );
  });

  it("shows the stored tagline and subcopy", () => {
    renderOnSite(<Footer />, UKRAINIAN_SITE);

    expect(footer()).toHaveTextContent("Гасло сайту");
    expect(footer()).toHaveTextContent("Підпис сайту");
  });

  it.each([
    { site: UKRAINIAN_SITE, home: "/uk" },
    { site: ENGLISH_SITE, home: "/" },
  ])("leads from the logo to $home", ({ site, home }) => {
    renderOnSite(<Footer />, site);

    expect(screen.getByRole("link", { name: "The Discipline Program" })).toHaveAttribute(
      "href",
      home,
    );
  });

  it("is marked as English on a Ukrainian page served in English", () => {
    renderOnSite(<Footer />, UKRAINIAN_SITE_IN_ENGLISH_WORDS);

    expect(languageOf(footer())).toBe("en");
  });

  it.each([
    { site: UKRAINIAN_SITE, title: "Ukrainian words on a Ukrainian page" },
    { site: ENGLISH_SITE, title: "English words on an English page" },
  ])("is not marked for $title", ({ site }) => {
    const { container } = renderOnSite(<Footer />, site);

    expect(footer()).toBeVisible();
    expect(languagesIn(container)).toEqual([]);
  });
});
