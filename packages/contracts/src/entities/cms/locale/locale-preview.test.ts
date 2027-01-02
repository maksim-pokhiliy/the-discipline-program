import { describe, expect, it } from "vitest";

import { localePreviewEntryPath } from "./index";

describe("the entry of the site to the preview of a language", () => {
  it("is an address of the site with the proof in it", () => {
    expect(localePreviewEntryPath("uk.1798900000.synthetic-mark_0")).toBe(
      "/api/preview?proof=uk.1798900000.synthetic-mark_0",
    );
  });

  it("keeps a proof with letters of an address in one piece", () => {
    expect(localePreviewEntryPath("a/b+c=&d#e")).toBe("/api/preview?proof=a%2Fb%2Bc%3D%26d%23e");
  });
});
