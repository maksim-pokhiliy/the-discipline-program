import { describe, expect, it } from "vitest";

import { parseGoogleFontsFamily } from "./google-fonts-family";

const family = "Acme Grotesk";

describe("parseGoogleFontsFamily", () => {
  it("rejects a missing family with or without axes", () => {
    expect(parseGoogleFontsFamily(":wght@400")).toBeUndefined();
    expect(parseGoogleFontsFamily("")).toBeUndefined();
  });

  it("reads a family with no axes", () => {
    expect(parseGoogleFontsFamily(family)).toEqual({ family, tuples: [] });
  });

  it("reads one tuple per weight of a weight list", () => {
    expect(parseGoogleFontsFamily(`${family}:wght@300;400`)).toEqual({
      family,
      tuples: [{ wght: "300" }, { wght: "400" }],
    });
  });

  it("reads a tuple of several axes", () => {
    expect(parseGoogleFontsFamily(`${family}:wdth,wght@50,600..800`)).toEqual({
      family,
      tuples: [{ wdth: "50", wght: "600..800" }],
    });
  });

  it("reads several tuples of several axes", () => {
    expect(parseGoogleFontsFamily(`${family}:ital,wght@0,400;1,700`)).toEqual({
      family,
      tuples: [
        { ital: "0", wght: "400" },
        { ital: "1", wght: "700" },
      ],
    });
  });

  it("rejects a tuple whose values do not match its tags", () => {
    expect(parseGoogleFontsFamily(`${family}:ital,wght@0,400;1`)).toBeUndefined();
    expect(parseGoogleFontsFamily(`${family}:wght@400,700`)).toBeUndefined();
    expect(parseGoogleFontsFamily(`${family}:,wght@0,400`)).toBeUndefined();
    expect(parseGoogleFontsFamily(`${family}:wght,wght@300,400`)).toBeUndefined();
  });

  it("rejects an axis list with no values", () => {
    expect(parseGoogleFontsFamily(`${family}:wght`)).toBeUndefined();
    expect(parseGoogleFontsFamily(`${family}:wght@`)).toBeUndefined();
    expect(parseGoogleFontsFamily(`${family}:wght@400;`)).toBeUndefined();
    expect(parseGoogleFontsFamily(`${family}:wdth,wght@50,`)).toBeUndefined();
  });
});
