import { describe, expect, it } from "vitest";

import { PAGE_SECTIONS_MAP } from "./pages.constants";
import { SECTION_DEFAULTS } from "./section-defaults";

const NAVIGATION = PAGE_SECTIONS_MAP.site.navigation;
const FOOTER = PAGE_SECTIONS_MAP.site.footer;
const UNDEFAULTED = PAGE_SECTIONS_MAP.contact.form;

describe("SECTION_DEFAULTS as the English behind the site", () => {
  it("holds the new words of the navigation and the footer", () => {
    expect(SECTION_DEFAULTS[NAVIGATION].loadingLabel).toBe("Loading\u2026");
    expect(SECTION_DEFAULTS[NAVIGATION].skipToContentLabel).toBe("Skip to content");
    expect(SECTION_DEFAULTS[FOOTER].originLabel).toBe("Created in Ukraine.");
  });

  it("refuses another text for a word and keeps the word", () => {
    const original = SECTION_DEFAULTS[FOOTER].originLabel;

    try {
      expect(() => Object.assign(SECTION_DEFAULTS[FOOTER], { originLabel: "Changed" })).toThrow(
        TypeError,
      );
      expect(SECTION_DEFAULTS[FOOTER].originLabel).toBe(original);
    } finally {
      Reflect.set(SECTION_DEFAULTS[FOOTER], "originLabel", original);
    }
  });

  it("refuses another section and keeps its list", () => {
    try {
      expect(() => Object.assign(SECTION_DEFAULTS, { [UNDEFAULTED]: { title: "Added" } })).toThrow(
        TypeError,
      );
      expect(Object.keys(SECTION_DEFAULTS)).not.toContain(UNDEFAULTED);
    } finally {
      Reflect.deleteProperty(SECTION_DEFAULTS, UNDEFAULTED);
    }
  });

  it("refuses a change in every section it holds", () => {
    const writable = Object.entries(SECTION_DEFAULTS)
      .filter(([, words]) => !Object.isFrozen(words))
      .map(([section]) => section);

    expect(writable).toEqual([]);
  });
});
