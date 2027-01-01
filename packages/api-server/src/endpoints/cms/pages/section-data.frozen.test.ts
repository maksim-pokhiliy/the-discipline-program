import { describe, expect, it } from "vitest";

import { EMPTY_SECTION_DATA } from "./page-sections";

describe("EMPTY_SECTION_DATA", () => {
  it("refuses a new field and stays empty", () => {
    try {
      expect(() => Object.assign(EMPTY_SECTION_DATA, { title: "Written by a reader" })).toThrow(
        TypeError,
      );
      expect(EMPTY_SECTION_DATA).toStrictEqual({});
    } finally {
      Reflect.deleteProperty(EMPTY_SECTION_DATA, "title");
    }
  });
});
