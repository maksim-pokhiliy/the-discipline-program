import { describe, expect, it } from "vitest";

import { fontFamilyList } from "./font-family-list";

const FIXTURE_FAMILIES = ["var(--font-base)", "Acme Grotesk", "sans-serif"] as const;

describe("fontFamilyList", () => {
  it.each([
    `var(--font-base), "Acme Grotesk", sans-serif`,
    `var(--font-base),"Acme Grotesk",sans-serif`,
    `var(--font-base), 'Acme Grotesk', sans-serif`,
  ])("lists the families of %s without their quotes", (fontFamily) => {
    expect(fontFamilyList(fontFamily)).toEqual(FIXTURE_FAMILIES);
  });

  it.each([undefined, ""])("lists no family for %s", (fontFamily) => {
    expect(fontFamilyList(fontFamily)).toEqual([]);
  });
});
