import { describe, expect, it } from "vitest";

import { langAttribute } from "@app/lib/site";

describe("langAttribute", () => {
  it.each([
    { own: "en", page: "uk", enclosing: undefined, lang: "en" },
    { own: "uk", page: "uk", enclosing: "en", lang: "uk" },
    { own: "en", page: "uk", enclosing: "en", lang: "en" },
    { own: "uk", page: "uk", enclosing: undefined, lang: undefined },
    { own: "uk", page: "uk", enclosing: "uk", lang: undefined },
    { own: "en", page: "en", enclosing: undefined, lang: undefined },
  ])(
    "gives $lang to $own text on a page in $page inside $enclosing",
    ({ own, page, enclosing, lang }) => {
      expect(langAttribute(own, page, enclosing)).toBe(lang);
    },
  );
});
