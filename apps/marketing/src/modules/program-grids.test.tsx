import { type ReactElement } from "react";

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type SiteData } from "@app/lib/site";
import { HomePageContent } from "@app/modules/home";
import { StorefrontProgramsPageContent } from "@app/modules/storefront";
import { readVisitedAddresses, setMockAddress } from "@app/test/mocks";
import { buildHomePage, buildStorefrontPage, GRID_WORDS } from "@app/test/page-data.fixtures";
import { languageOf } from "@app/test/queries";
import { renderOnSite } from "@app/test/render";
import { ENGLISH_SITE, UKRAINIAN_SITE } from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

type GridWords = Partial<typeof GRID_WORDS>;

type GridCase = {
  name: string;
  path: string;
  content: (words: GridWords, locale: "en" | "uk") => ReactElement;
};

const FALLBACKS = {
  freeLabel: "Free",
  cardActionLabel: "Learn More",
  modalDismissLabel: "Close",
  modalActionLabel: "Get started",
};

const homeContent: GridCase["content"] = (words, locale) => (
  <HomePageContent
    data={{
      ...buildHomePage(locale),
      hero: null,
      contact: null,
      storefront: { title: "Програми на головній", ...words },
    }}
    locale={locale}
  />
);

const storefrontContent: GridCase["content"] = (words, locale) => (
  <StorefrontProgramsPageContent
    data={{
      ...buildStorefrontPage(locale),
      hero: null,
      cta: null,
      grid: { title: "Усі програми", ...words },
    }}
    locale={locale}
  />
);

const GRIDS: GridCase[] = [
  { name: "home", path: "/uk", content: homeContent },
  { name: "storefront", path: "/uk/storefront", content: storefrontContent },
];

const renderGrid = (ui: ReactElement, address: string, site: SiteData): void => {
  setMockAddress(address);
  renderOnSite(ui, site);
};

const openProgram = (actionLabel: string): HTMLElement => {
  fireEvent.click(screen.getByRole("button", { name: actionLabel }));

  return screen.getByRole("dialog");
};

const closeProgram = (dismissLabel: string): void => {
  const [dismiss] = within(screen.getByRole("dialog")).getAllByRole("button", {
    name: dismissLabel,
  });

  fireEvent.click(dismiss ?? screen.getByRole("dialog"));
};

beforeEach(() => {
  setMockAddress("/");
});

describe.each(GRIDS)("the $name grid", ({ path, content }) => {
  it("shows the English fallbacks, marked, on a Ukrainian page without the four words", () => {
    renderGrid(content({}, "uk"), path, UKRAINIAN_SITE);

    expect(languageOf(screen.getByText(FALLBACKS.freeLabel))).toBe("en");
    expect(languageOf(screen.getByText(FALLBACKS.cardActionLabel))).toBe("en");

    const dialog = openProgram(FALLBACKS.cardActionLabel);

    expect(languageOf(within(dialog).getByText(FALLBACKS.modalDismissLabel))).toBe("en");
    expect(languageOf(within(dialog).getByText(FALLBACKS.modalActionLabel))).toBe("en");
    expect(
      within(dialog).getAllByRole("button", { name: FALLBACKS.modalDismissLabel }),
    ).toHaveLength(2);
  });

  it("shows the stored words when the section has them", () => {
    renderGrid(content(GRID_WORDS, "uk"), path, UKRAINIAN_SITE);

    expect(screen.getByText(GRID_WORDS.freeLabel)).toBeInTheDocument();

    const dialog = openProgram(GRID_WORDS.cardActionLabel);

    expect(
      within(dialog).getAllByRole("button", { name: GRID_WORDS.modalDismissLabel }),
    ).toHaveLength(2);
    expect(
      within(dialog).getByRole("button", { name: GRID_WORDS.modalActionLabel }),
    ).toBeInTheDocument();
  });

  it("opens the lead form for the program, its X named by the grid's word", async () => {
    renderGrid(content(GRID_WORDS, "uk"), path, UKRAINIAN_SITE);
    fireEvent.click(
      within(openProgram(GRID_WORDS.cardActionLabel)).getByRole("button", {
        name: GRID_WORDS.modalActionLabel,
      }),
    );

    await waitFor(() => {
      const dialog = screen.getByRole("dialog");

      expect(dialog).toHaveTextContent("Твій вибір: Сила");
      expect(
        within(dialog).getByRole("button", { name: GRID_WORDS.modalDismissLabel }),
      ).toBeInTheDocument();
    });
  });

  it("leads to the program's address and back on a Ukrainian page", async () => {
    renderGrid(content(GRID_WORDS, "uk"), path, UKRAINIAN_SITE);
    openProgram(GRID_WORDS.cardActionLabel);
    closeProgram(GRID_WORDS.modalDismissLabel);

    await waitFor(() => {
      expect(readVisitedAddresses()).toEqual([`${path}?program=strength`, path]);
    });
  });
});

describe("the addresses of a program in English", () => {
  it.each([
    { name: "home", path: "/", content: homeContent, opened: "/?program=strength" },
    {
      name: "storefront",
      path: "/storefront",
      content: storefrontContent,
      opened: "/storefront?program=strength",
    },
  ])("stay as they are today on the $name page", async ({ path, content, opened }) => {
    renderGrid(content(GRID_WORDS, "en"), path, ENGLISH_SITE);
    openProgram(GRID_WORDS.cardActionLabel);
    closeProgram(GRID_WORDS.modalDismissLabel);

    await waitFor(() => {
      expect(readVisitedAddresses()).toEqual([opened, path]);
    });
  });
});
