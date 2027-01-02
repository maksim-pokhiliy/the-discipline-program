import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import {
  getContactPageResponseSchema,
  getHomePageResponseSchema,
  getStorefrontProgramsPageResponseSchema,
} from "@repo/contracts/cms/pages";
import { adminProductSchema } from "@repo/contracts/cms/product";

import { cleanup } from "../../../test/helpers";
import { seedLocaleCatalog } from "../locale/__fixtures__/locale-catalog";
import {
  captureMarketingPagesState,
  clearMarketingPagesState,
  type MarketingPagesState,
  restoreMarketingPagesState,
} from "../pages/__fixtures__/marketing-pages-state";
import { cmsPagesPublicApi } from "../pages/public";

import { seedProductTranslation, seedTranslationProduct } from "./__fixtures__/translations";
import { createCmsProductAdminApi } from "./admin";

const FIRST_IN_ORDER = new Date("1900-01-01T10:00:00.000Z");

type MarkedItem = { slug: string; servedLocale: LocaleCode };

const READERS: { name: string; read: (locale: LocaleCode) => Promise<MarkedItem[]> }[] = [
  {
    name: "the home products",
    read: async (locale) =>
      getHomePageResponseSchema.parse(await cmsPagesPublicApi.getHomePage(locale)).productsList,
  },
  {
    name: "the storefront products",
    read: async (locale) =>
      getStorefrontProgramsPageResponseSchema.parse(
        await cmsPagesPublicApi.getStorefrontProgramsPage(locale),
      ).productsList,
  },
  {
    name: "the program options of the contact form",
    read: async (locale) =>
      getContactPageResponseSchema.parse(await cmsPagesPublicApi.getContactPage(locale))
        .programOptions,
  },
];

describe("the language a product was served in", () => {
  let snapshot: MarketingPagesState;
  const rows: { table: string; id: string }[] = [];
  const slugs = { live: "", draft: "", untranslated: "" };

  const seed = async () => {
    const product = await seedTranslationProduct({ createdAt: FIRST_IN_ORDER });

    rows.push({ table: "product", id: product.id });

    return product;
  };

  const marksOf = (items: readonly MarkedItem[]) => ({
    live: items.find(({ slug }) => slug === slugs.live)?.servedLocale,
    draft: items.find(({ slug }) => slug === slugs.draft)?.servedLocale,
    untranslated: items.find(({ slug }) => slug === slugs.untranslated)?.servedLocale,
  });

  beforeAll(async () => {
    snapshot = await captureMarketingPagesState();
    await clearMarketingPagesState();
    await seedLocaleCatalog();

    const live = await seed();
    const draft = await seed();
    const untranslated = await seed();

    await seedProductTranslation(live.id);
    await seedProductTranslation(draft.id, { isActive: false });
    Object.assign(slugs, { live: live.slug, draft: draft.slug, untranslated: untranslated.slug });
  });

  afterAll(async () => {
    await cleanup(...rows);
    await restoreMarketingPagesState(snapshot);
  });

  it.each(READERS)(
    "$name say uk for a live translation and en for a draft or a missing one",
    async ({ read }) => {
      expect(marksOf(await read("uk"))).toStrictEqual({
        live: "uk",
        draft: "en",
        untranslated: "en",
      });
    },
  );

  it.each(READERS)("$name say en for every product in English", async ({ read }) => {
    expect(marksOf(await read("en"))).toStrictEqual({
      live: "en",
      draft: "en",
      untranslated: "en",
    });
  });

  it("keeps the mark out of what the admin reads", async () => {
    const products = await createCmsProductAdminApi({ deleteImage: vi.fn() }).getAll();
    const product = products.find(({ slug }) => slug === slugs.live);

    expect(product).toBeDefined();
    expect(Object.keys(product ?? {})).not.toContain("servedLocale");
    expect(Object.keys(adminProductSchema.shape)).not.toContain("servedLocale");
  });
});
