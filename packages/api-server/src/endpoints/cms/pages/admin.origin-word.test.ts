import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";
import { PAGE_SECTIONS_MAP, PageSlug } from "@repo/contracts/cms/pages";

import { cleanupRaw } from "../../../test/helpers";
import { seedLocaleCatalog, UKRAINIAN } from "../locale/__fixtures__/locale-catalog";

import { cmsPagesAdminApi } from "./__fixtures__/admin-pages";
import {
  captureMarketingPagesState,
  clearMarketingPagesState,
  type MarketingPagesState,
  restoreMarketingPagesState,
} from "./__fixtures__/marketing-pages-state";
import { readTranslationRow, seedTranslationRow } from "./__fixtures__/translation-rows";
import { cmsPagesPublicApi } from "./public";

const FOOTER = PAGE_SECTIONS_MAP.site.footer;
const OLD_FOOTER = { tagline: "Old tagline", subcopy: "Old subcopy", rightsLabel: "Old rights" };
const FULL_FOOTER = { ...OLD_FOOTER, originLabel: "Made here." };
const UK_OLD_FOOTER = { tagline: "Гасло", subcopy: "Підпис", rightsLabel: "Права" };
const UK_FULL_FOOTER = { ...UK_OLD_FOOTER, originLabel: "Зроблено тут." };

const saveFooter = (data: Partial<typeof FULL_FOOTER>, locale = DEFAULT_LOCALE_CODE) =>
  cmsPagesAdminApi.updateSection({ pageSlug: PageSlug.SITE, section: FOOTER, data, locale });

describe("the origin statement as a word of the footer", () => {
  let snapshot: MarketingPagesState;

  beforeAll(async () => {
    snapshot = await captureMarketingPagesState();
    await clearMarketingPagesState();
    await seedLocaleCatalog();
  });

  beforeEach(async () => {
    await cleanupRaw.marketingPageSection.deleteMany();
    await seedTranslationRow(PageSlug.SITE, FOOTER, OLD_FOOTER);
  });

  afterAll(async () => {
    await restoreMarketingPagesState(snapshot);
  });

  it("serves a stored footer without the word, and stores the word once it is saved", async () => {
    expect((await cmsPagesPublicApi.getSitePage()).footer).toEqual(OLD_FOOTER);

    await saveFooter(FULL_FOOTER);

    expect((await cmsPagesPublicApi.getSitePage()).footer).toEqual(FULL_FOOTER);
  });

  it("keeps a translation without the word a draft once English has it, and live with it", async () => {
    await saveFooter(FULL_FOOTER);
    await saveFooter(UK_OLD_FOOTER, UKRAINIAN.code);

    expect(await readTranslationRow(PageSlug.SITE, FOOTER, UKRAINIAN.code)).toMatchObject({
      data: UK_OLD_FOOTER,
      isActive: false,
    });

    await saveFooter(UK_FULL_FOOTER, UKRAINIAN.code);

    expect(await readTranslationRow(PageSlug.SITE, FOOTER, UKRAINIAN.code)).toMatchObject({
      data: UK_FULL_FOOTER,
      isActive: true,
    });
  });
});
