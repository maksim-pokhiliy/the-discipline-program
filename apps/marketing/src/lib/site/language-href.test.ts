import { describe, expect, it } from "vitest";

import { languageHref } from "@app/lib/site";

const PROGRAM = "program=strength";

describe("languageHref", () => {
  it.each([
    {
      from: "en",
      to: "uk",
      pathname: "/storefront",
      search: PROGRAM,
      href: `/uk/storefront?${PROGRAM}`,
    },
    {
      from: "en",
      to: "uk",
      pathname: "/storefront",
      search: `?${PROGRAM}`,
      href: `/uk/storefront?${PROGRAM}`,
    },
    { from: "en", to: "uk", pathname: "/", search: PROGRAM, href: `/uk?${PROGRAM}` },
    { from: "en", to: "uk", pathname: "/faq", search: "", href: "/uk/faq" },
    { from: "uk", to: "en", pathname: "/uk", search: "", href: "/" },
    { from: "uk", to: "en", pathname: "/uk", search: PROGRAM, href: `/?${PROGRAM}` },
    { from: "uk", to: "en", pathname: "/uk/contact", search: "", href: "/contact" },
    { from: "uk", to: "pl", pathname: "/uk/about", search: "", href: "/pl/about" },
  ])(
    "keeps the page and its query: $pathname with '$search', $from to $to",
    ({ href, ...input }) => {
      expect(languageHref(input)).toBe(href);
    },
  );

  it.each([
    { from: "en", to: "uk", pathname: "/blog", search: "p=2", href: "/uk" },
    { from: "en", to: "uk", pathname: "/blog/x", search: PROGRAM, href: "/uk" },
    { from: "en", to: "uk", pathname: "/nope", search: PROGRAM, href: "/uk" },
    { from: "uk", to: "en", pathname: "/uk/nope", search: PROGRAM, href: "/" },
    { from: "uk", to: "pl", pathname: "/uk/blog", search: "", href: "/pl" },
    { from: "en", to: "uk", pathname: "//elsewhere.example/about", search: "", href: "/uk" },
  ])(
    "leads from a page with no counterpart to the home with no query: $pathname, $from to $to",
    ({ href, ...input }) => {
      expect(languageHref(input)).toBe(href);
    },
  );

  it.each([
    {
      locale: "uk",
      pathname: "/uk/storefront",
      search: PROGRAM,
      href: `/uk/storefront?${PROGRAM}`,
    },
    { locale: "en", pathname: "/blog/x", search: "p=2", href: "/blog/x?p=2" },
    { locale: "uk", pathname: "/uk/nope", search: "", href: "/uk/nope" },
  ])("gives the current language the address as it stands: $href", ({ locale, href, ...page }) => {
    expect(languageHref({ ...page, from: locale, to: locale })).toBe(href);
  });
});
