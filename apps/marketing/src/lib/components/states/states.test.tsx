import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PageLoading, SiteError, SiteNotFound } from "@app/lib/components/states";
import { languageOf, languagesIn } from "@app/test/queries";
import { renderOnSite } from "@app/test/render";
import {
  ENGLISH_SITE,
  UKRAINIAN_SITE,
  UKRAINIAN_SITE_IN_ENGLISH_WORDS,
} from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const FAILURE = Object.assign(new Error("Synthetic page failure"), { digest: "digest-42" });
const ignoreReset = (): void => undefined;

describe("PageLoading", () => {
  it("is a status named by the stored word, with no text and a hidden spinner", () => {
    renderOnSite(<PageLoading />, UKRAINIAN_SITE);

    const status = screen.getByRole("status", { name: "Завантаження…" });

    expect(status).toHaveTextContent(/^$/);
    expect(status.querySelector('[aria-hidden="true"]')).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("is marked as English on a Ukrainian page served in English", () => {
    renderOnSite(<PageLoading />, UKRAINIAN_SITE_IN_ENGLISH_WORDS);

    expect(languageOf(screen.getByRole("status", { name: "Loading…" }))).toBe("en");
  });
});

describe("SiteNotFound", () => {
  it.each([
    { site: UKRAINIAN_SITE, title: "Сторінки немає", label: "На головну", home: "/uk" },
    { site: ENGLISH_SITE, title: "Page not found", label: "Go home", home: "/" },
  ])("says $title and leads to $home", ({ site, title, label, home }) => {
    renderOnSite(<SiteNotFound />, site);

    expect(screen.getByText("404")).toBeVisible();
    expect(screen.getByText(title)).toBeVisible();
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", home);
  });
});

describe("SiteError", () => {
  it("shows the stored words with the digest and leads home", () => {
    const { container } = renderOnSite(
      <SiteError error={FAILURE} reset={ignoreReset} />,
      UKRAINIAN_SITE,
    );

    expect(screen.getByText("Помилка")).toBeVisible();
    expect(screen.getByText("Щось зламалося")).toBeVisible();
    expect(container).toHaveTextContent("Код: digest-42");
    expect(screen.getByRole("link", { name: "На головну" })).toHaveAttribute("href", "/uk");
  });

  it("tries the page again by its button", () => {
    const reset = vi.fn<() => void>();

    renderOnSite(<SiteError error={FAILURE} reset={reset} />, UKRAINIAN_SITE);
    fireEvent.click(screen.getByRole("button", { name: "Ще раз" }));

    expect(reset).toHaveBeenCalledOnce();
  });
});

describe("the language of the special pages", () => {
  const PAGES = [
    { name: "404", ui: <SiteNotFound />, english: "Page not found", ukrainian: "Сторінки немає" },
    {
      name: "error",
      ui: <SiteError error={FAILURE} reset={ignoreReset} />,
      english: "Something went wrong",
      ukrainian: "Щось зламалося",
    },
  ];

  it.each(PAGES)("is marked on the $name page when its words are English", ({ ui, english }) => {
    renderOnSite(ui, UKRAINIAN_SITE_IN_ENGLISH_WORDS);

    expect(languageOf(screen.getByText(english))).toBe("en");
    expect(languageOf(screen.getByRole("link", { name: "Go home" }))).toBe("en");
  });

  it.each(PAGES)("is not marked on the $name page otherwise", ({ ui, english, ukrainian }) => {
    const { container, unmount } = renderOnSite(ui, UKRAINIAN_SITE);

    expect(screen.getByText(ukrainian)).toBeVisible();
    expect(languagesIn(container)).toEqual([]);
    unmount();

    const { container: englishContainer } = renderOnSite(ui, ENGLISH_SITE);

    expect(screen.getByText(english)).toBeVisible();
    expect(languagesIn(englishContainer)).toEqual([]);
  });
});
