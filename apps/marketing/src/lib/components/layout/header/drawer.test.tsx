import { fireEvent, screen, waitFor, within } from "@testing-library/react";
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

const PHONE_WIDTH_PX = 390;

const openDrawer = (site: SiteData, openMenuLabel: string): void => {
  renderOnSite(<MarketingHeader />, site);
  fireEvent.click(screen.getByRole("button", { name: openMenuLabel }));
};

beforeEach(() => {
  setViewportWidth(PHONE_WIDTH_PX);
  setMockAddress("/uk");
});

describe("the drawer", () => {
  it("opens and closes by buttons named with the stored words", async () => {
    openDrawer(UKRAINIAN_SITE, "Відкрити меню");

    expect(screen.getByRole("navigation", { name: "Меню сайту" })).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Закрити меню" }));

    await waitFor(() => {
      expect(screen.queryByRole("navigation", { name: "Меню сайту" })).not.toBeInTheDocument();
    });
  });

  it("holds the six links of the menu and no language switch", () => {
    openDrawer(UKRAINIAN_SITE, "Відкрити меню");

    const links = screen.getAllByRole("link");

    expect(
      within(screen.getByRole("navigation", { name: "Меню сайту" }))
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["/uk", "/uk/storefront", "/uk/about", "/blog", "/uk/faq", "/uk/contact"]);
    expect(links.filter((link) => link.hasAttribute("hreflang"))).toEqual([]);
    expect(screen.getAllByRole("button")).toEqual([
      screen.getByRole("button", { name: "Закрити меню" }),
    ]);
  });

  it("is marked with the language of its words on a Ukrainian page served in English", () => {
    openDrawer(UKRAINIAN_SITE_IN_ENGLISH_WORDS, "Open menu");

    expect(languageOf(screen.getByRole("button", { name: "Close menu" }))).toBe("en");
    expect(languageOf(screen.getByRole("link", { name: "Programs" }))).toBe("en");
  });

  it.each([
    { title: "Ukrainian words on a Ukrainian page", site: UKRAINIAN_SITE, label: "Відкрити меню" },
    { title: "English words on an English page", site: ENGLISH_SITE, label: "Open menu" },
  ])("is not marked for $title", ({ site, label }) => {
    openDrawer(site, label);

    expect(languageOf(screen.getByRole("navigation"))).toBeNull();
  });
});
