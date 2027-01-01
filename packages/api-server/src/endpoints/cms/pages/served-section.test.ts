import { expect, it, vi } from "vitest";

import { PAGE_SECTIONS_MAP, PageSlug } from "@repo/contracts/cms/pages";

import { prisma } from "../../../db/client";
import { UKRAINIAN } from "../locale/__fixtures__/locale-catalog";

import { setupLocalizedPageState } from "./__fixtures__/localized-page-state";
import { insertSectionRows } from "./__fixtures__/localized-section-rows";
import { FULL_SECTION_DATA } from "./__fixtures__/section-data";
import { cmsPagesPublicApi } from "./public";

const { hero, seo } = PAGE_SECTIONS_MAP.about;

setupLocalizedPageState(() => Promise.resolve());

it("the seo of a page takes one query, for its own section in both languages", async () => {
  await insertSectionRows(
    PageSlug.ABOUT,
    UKRAINIAN.code,
    [hero, seo].map((section) => ({ section, data: FULL_SECTION_DATA[section], isActive: true })),
  );

  const sectionQueries = vi.spyOn(prisma.marketingPageSection, "findMany");

  await cmsPagesPublicApi.getPageSeo(PageSlug.ABOUT, UKRAINIAN.code);

  expect(sectionQueries).toHaveBeenCalledOnce();

  const rows = await sectionQueries.mock.results[0]?.value;

  expect(rows).toHaveLength(2);
  expect(rows).toEqual([
    expect.objectContaining({ section: seo }),
    expect.objectContaining({ section: seo }),
  ]);
});
