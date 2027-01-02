import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SiteLink, SiteText, useSite } from "@app/lib/site";
import { renderOnSite, renderPlain } from "@app/test/render";
import { ENGLISH_SITE, inEnglish, inUkrainian, UKRAINIAN_SITE } from "@app/test/site.fixtures";

const Reader = () => {
  const { locale, languages, chrome, href, langAttribute } = useSite();

  return (
    <dl>
      <dd data-testid="locale">{locale}</dd>
      <dd data-testid="languages">{languages.map(({ name }) => name).join(", ")}</dd>
      <dd data-testid="word">{chrome.errors.words.homeLabel.text}</dd>
      <dd data-testid="href">{href("/about")}</dd>
      <dd data-testid="english">{langAttribute("en") ?? "none"}</dd>
      <dd data-testid="own">{langAttribute(locale) ?? "none"}</dd>
      <dd data-testid="inside-english">{langAttribute(locale, "en") ?? "none"}</dd>
    </dl>
  );
};

const read = (name: string): string | null => screen.getByTestId(name).textContent;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useSite", () => {
  it("gives a Ukrainian page its language, its words, its links and its marks", () => {
    renderOnSite(<Reader />, UKRAINIAN_SITE);

    expect(read("locale")).toBe("uk");
    expect(read("languages")).toBe("English, Українська");
    expect(read("word")).toBe("На головну");
    expect(read("href")).toBe("/uk/about");
    expect(read("english")).toBe("en");
    expect(read("own")).toBe("none");
    expect(read("inside-english")).toBe("uk");
  });

  it("leaves links and elements of an English page alone", () => {
    renderOnSite(<Reader />, ENGLISH_SITE);

    expect(read("href")).toBe("/about");
    expect(read("english")).toBe("none");
  });

  it("refuses to work outside the provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(() => renderPlain(<Reader />)).toThrow("useSite must be used inside SiteProvider");
  });
});

describe("SiteLink", () => {
  it("leads to the address in the page's language and keeps its other props", () => {
    renderOnSite(
      <SiteLink href="/storefront?program=x" aria-label="Програма" id="program-link">
        Далі
      </SiteLink>,
      UKRAINIAN_SITE,
    );

    const link = screen.getByRole("link", { name: "Програма" });

    expect(link).toHaveAttribute("href", "/uk/storefront?program=x");
    expect(link).toHaveAttribute("id", "program-link");
    expect(link).toHaveTextContent("Далі");
  });

  it("leaves an external address as it is", () => {
    renderOnSite(<SiteLink href="https://example.com/a">Далі</SiteLink>, UKRAINIAN_SITE);

    expect(screen.getByRole("link", { name: "Далі" })).toHaveAttribute(
      "href",
      "https://example.com/a",
    );
  });
});

describe("SiteText", () => {
  it("marks a word whose language is not that of what is around it", () => {
    renderOnSite(<SiteText word={inEnglish("Close")} within="uk" />, UKRAINIAN_SITE);

    const word = screen.getByText("Close");

    expect(word.tagName).toBe("SPAN");
    expect(word).toHaveAttribute("lang", "en");
  });

  it("gives the bare text of a word in the language around it", () => {
    renderOnSite(
      <p>
        <SiteText word={inUkrainian("Закрити")} within="uk" />
      </p>,
      UKRAINIAN_SITE,
    );

    expect(screen.getByText("Закрити").innerHTML).toBe("Закрити");
    expect(screen.getByText("Закрити").tagName).toBe("P");
  });
});
