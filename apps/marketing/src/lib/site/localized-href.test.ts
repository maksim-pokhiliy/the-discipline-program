import { describe, expect, it } from "vitest";

import { localizedHref } from "@app/lib/site";

const INTERNAL = [
  { stored: "/", prefixed: "/uk" },
  { stored: "/storefront", prefixed: "/uk/storefront" },
  { stored: "/faq", prefixed: "/uk/faq" },
  { stored: "/?program=x", prefixed: "/uk?program=x" },
  { stored: "/#programs", prefixed: "/uk#programs" },
  { stored: "/storefront?a=1#b", prefixed: "/uk/storefront?a=1#b" },
  { stored: "/blogger", prefixed: "/uk/blogger" },
];

const LEFT_AS_STORED = [
  "/blog",
  "/blog/x",
  "/blog?p=2",
  "/blog#a",
  "/uk",
  "/uk/about",
  "/pl/about",
  "https://example.com/storefront",
  "//host.example/x",
  "mailto:coach@example.com",
  "tel:+380000000000",
  "#content",
  "",
  "storefront",
];

describe("localizedHref", () => {
  it.each(INTERNAL)("leads $stored to $prefixed on a Ukrainian page", ({ stored, prefixed }) => {
    expect(localizedHref(stored, "uk")).toBe(prefixed);
  });

  it.each(LEFT_AS_STORED)("leaves %j as stored on a Ukrainian page", (stored) => {
    expect(localizedHref(stored, "uk")).toBe(stored);
  });

  it.each([...INTERNAL.map(({ stored }) => stored), ...LEFT_AS_STORED])(
    "leaves %j as stored on an English page",
    (stored) => {
      expect(localizedHref(stored, "en")).toBe(stored);
    },
  );
});
