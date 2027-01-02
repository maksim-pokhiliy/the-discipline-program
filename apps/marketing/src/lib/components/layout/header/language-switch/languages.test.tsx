import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type PublicLocale } from "@repo/contracts/cms/locale";

import { type SiteData } from "@app/lib/site";
import { setViewportWidth } from "@app/test/browser";
import {
  DESKTOP_WIDTH_PX,
  languageLinks,
  languageList,
  languageRows,
  openSwitch,
  PHONE_WIDTH_PX,
  renderHeaderAt,
  switchButton,
  TABLET_WIDTH_PX,
} from "@app/test/language-switch";
import {
  ENGLISH_LANGUAGE,
  ENGLISH_SITE,
  UKRAINIAN_LANGUAGE,
  UKRAINIAN_SITE,
} from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const LABEL = "Змінити мову";
const POLISH_LANGUAGE: PublicLocale = { code: "pl", name: "Polski" };
const LONG_NAME = "Українська мова ".repeat(4).slice(0, 60).replace(/ $/, "!");

const withLanguages = (languages: PublicLocale[]): SiteData => ({ ...UKRAINIAN_SITE, languages });

beforeEach(() => {
  setViewportWidth(DESKTOP_WIDTH_PX);
});

describe("the languages in the switch", () => {
  it.each([
    { enabled: "no", languages: [], width: DESKTOP_WIDTH_PX },
    { enabled: "no", languages: [], width: PHONE_WIDTH_PX },
    { enabled: "one", languages: [ENGLISH_LANGUAGE], width: DESKTOP_WIDTH_PX },
    { enabled: "one", languages: [ENGLISH_LANGUAGE], width: TABLET_WIDTH_PX },
    { enabled: "one", languages: [ENGLISH_LANGUAGE], width: PHONE_WIDTH_PX },
  ])("are not offered at $width px with $enabled enabled language", ({ languages, width }) => {
    setViewportWidth(width);
    renderHeaderAt("/uk", withLanguages(languages));

    expect(screen.getByRole("link", { name: "The Discipline Program" })).toBeVisible();
    expect(
      screen.queryByRole("button", { name: new RegExp(LABEL), hidden: true }),
    ).not.toBeInTheDocument();
    expect(document.querySelectorAll("a[hreflang]")).toHaveLength(0);
  });

  it("stand in a hidden list that one closed button controls", () => {
    renderHeaderAt("/uk", UKRAINIAN_SITE);

    expect(screen.getAllByRole("button", { name: new RegExp(LABEL) })).toHaveLength(1);
    expect(switchButton(LABEL)).toHaveAttribute("aria-expanded", "false");
    expect(languageList(LABEL)).not.toBeVisible();
  });

  it("are links with the typed names, each in its language, the current one marked", () => {
    renderHeaderAt("/uk/about", UKRAINIAN_SITE);
    openSwitch(LABEL);

    expect(switchButton(LABEL)).toHaveAttribute("aria-expanded", "true");
    expect(languageList(LABEL)).toBeVisible();
    expect(languageRows(LABEL)).toEqual([
      { text: "English", href: "/about", lang: "en", hreflang: "en", current: null },
      { text: "Українська", href: "/uk/about", lang: "uk", hreflang: "uk", current: "true" },
    ]);
  });

  it("gain a row in catalog order with a third one", () => {
    renderHeaderAt(
      "/uk/about",
      withLanguages([UKRAINIAN_LANGUAGE, POLISH_LANGUAGE, ENGLISH_LANGUAGE]),
    );
    openSwitch(LABEL);

    expect(languageRows(LABEL)).toEqual([
      { text: "Українська", href: "/uk/about", lang: "uk", hreflang: "uk", current: "true" },
      { text: "Polski", href: "/pl/about", lang: "pl", hreflang: "pl", current: null },
      { text: "English", href: "/about", lang: "en", hreflang: "en", current: null },
    ]);
  });

  it("keep a name of 60 characters whole in the list and in the name of the button", () => {
    expect(LONG_NAME).toHaveLength(60);

    renderHeaderAt("/uk", withLanguages([ENGLISH_LANGUAGE, { code: "uk", name: LONG_NAME }]));
    openSwitch(LABEL);

    expect(languageRows(LABEL).map(({ text }) => text)).toEqual(["English", LONG_NAME]);
    expect(switchButton(LABEL)).toHaveAccessibleName(`${LABEL}: ${LONG_NAME}`);
  });
});

describe("where the switch leads", () => {
  it.each([
    {
      address: "/uk/storefront?program=x",
      site: UKRAINIAN_SITE,
      label: LABEL,
      links: ["/storefront?program=x", "/uk/storefront?program=x"],
    },
    {
      address: "/storefront?program=x",
      site: ENGLISH_SITE,
      label: "Change language",
      links: ["/storefront?program=x", "/uk/storefront?program=x"],
    },
    { address: "/", site: ENGLISH_SITE, label: "Change language", links: ["/", "/uk"] },
    {
      address: "/blog/x",
      site: ENGLISH_SITE,
      label: "Change language",
      links: ["/blog/x", "/uk"],
    },
    { address: "/uk/nope", site: UKRAINIAN_SITE, label: LABEL, links: ["/", "/uk/nope"] },
  ])("from $address", ({ address, site, label, links }) => {
    renderHeaderAt(address, site);

    expect(languageLinks(label).map((link) => link.getAttribute("href"))).toEqual(links);
  });
});
