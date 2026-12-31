import { describe, expect, it } from "vitest";

import * as site from "../entities/cms/locale";

import * as common from ".";

describe("the code of a language", () => {
  it("is one and the same from the site's entry point and from the common one", () => {
    expect(common.localeCodeSchema).toBe(site.localeCodeSchema);
    expect(common.LOCALE_CONSTANTS).toBe(site.LOCALE_CONSTANTS);
    expect(common.RESERVED_LOCALE_CODES).toBe(site.RESERVED_LOCALE_CODES);
    expect([common.DEFAULT_LOCALE_CODE, site.DEFAULT_LOCALE_CODE]).toEqual(["en", "en"]);
  });
});
