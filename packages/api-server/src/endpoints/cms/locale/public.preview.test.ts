import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_LOCALE_CODE, DEFAULT_LOCALE_NAME } from "@repo/contracts/cms/locale";

import { cleanupRaw } from "../../../test/helpers";
import {
  captureMarketingPagesState,
  clearMarketingPagesState,
  restoreMarketingPagesState,
  type MarketingPagesState,
} from "../pages/__fixtures__/marketing-pages-state";

import {
  CATALAN,
  FRENCH,
  GERMAN,
  seedLocaleCatalog,
  UKRAINIAN,
  UNKNOWN_LOCALE_CODE,
} from "./__fixtures__/locale-catalog";
import { watchLocaleQueries } from "./__fixtures__/locale-queries";
import { cmsLocalePreviewApi } from "./public";

const POLISH = { code: "pl", name: "Polski", isEnabled: false, sortOrder: 2 };

const ENGLISH_ROW = { code: DEFAULT_LOCALE_CODE, name: DEFAULT_LOCALE_NAME };
const UKRAINIAN_ROW = { code: UKRAINIAN.code, name: UKRAINIAN.name };
const GERMAN_ROW = { code: GERMAN.code, name: GERMAN.name };
const FRENCH_ROW = { code: FRENCH.code, name: FRENCH.name };
const CATALAN_ROW = { code: CATALAN.code, name: CATALAN.name };
const ENABLED = [ENGLISH_ROW, UKRAINIAN_ROW, FRENCH_ROW, CATALAN_ROW];

describe("the catalog of a preview", () => {
  let snapshot: MarketingPagesState;

  beforeAll(async () => {
    snapshot = await captureMarketingPagesState();
  });

  beforeEach(async () => {
    await clearMarketingPagesState();
    await seedLocaleCatalog();
    await cleanupRaw.marketingLocale.create({ data: POLISH });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await restoreMarketingPagesState(snapshot);
  });

  it("lists a language that is off in its place, names it, and lists no other that is off", async () => {
    expect(await cmsLocalePreviewApi.getCatalog(GERMAN.code)).toStrictEqual({
      languages: [ENGLISH_ROW, UKRAINIAN_ROW, GERMAN_ROW, FRENCH_ROW, CATALAN_ROW],
      previewed: GERMAN_ROW,
    });
  });

  it.each([
    ["a language that is on", UKRAINIAN.code],
    ["a language that is gone", UNKNOWN_LOCALE_CODE],
    ["English", DEFAULT_LOCALE_CODE],
  ])("is the public one and previews nothing for %s", async (_name, code) => {
    expect(await cmsLocalePreviewApi.getCatalog(code)).toStrictEqual({
      languages: ENABLED,
      previewed: null,
    });
  });

  it.each([GERMAN.code, UKRAINIAN.code, UNKNOWN_LOCALE_CODE, DEFAULT_LOCALE_CODE])(
    "takes one query for %s",
    async (code) => {
      const countQueries = watchLocaleQueries();

      await cmsLocalePreviewApi.getCatalog(code);

      expect(countQueries()).toBe(1);
    },
  );

  it("creates nothing in an empty table", async () => {
    await cleanupRaw.marketingLocale.deleteMany();

    expect(await cmsLocalePreviewApi.getCatalog(GERMAN.code)).toStrictEqual({
      languages: [],
      previewed: null,
    });
    expect(await cleanupRaw.marketingLocale.count()).toBe(0);
  });
});
