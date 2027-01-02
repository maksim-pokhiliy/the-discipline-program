import { describe, expect, it } from "vitest";

import { cleanupRaw } from "../../../test/helpers";
import { cmsPagesPublicApi } from "../pages/public";

import { FEATURES, useTestProducts } from "./__fixtures__/admin-products";

const createProduct = useTestProducts();
const PHOTO = "https://synthetic.public.blob.vercel-storage.com/products/public.jpg";

describe("public product features", () => {
  it("home and storefront return feature texts in order", async () => {
    const product = await createProduct({ imageUrl: PHOTO });

    await cleanupRaw.product.update({
      where: { id: product.id },
      data: { createdAt: new Date("1900-01-01T00:00:00.000Z") },
    });
    const home = await cmsPagesPublicApi.getHomePage();
    const storefront = await cmsPagesPublicApi.getStorefrontProgramsPage();
    const expected = FEATURES.map(({ text }) => text);

    expect(home.productsList.find(({ id }) => id === product.id)?.features).toEqual(expected);
    expect(storefront.productsList.find(({ id }) => id === product.id)?.features).toEqual(expected);
    expect(home.productsList.find(({ id }) => id === product.id)?.imageUrl).toBe(PHOTO);
    expect(storefront.productsList.find(({ id }) => id === product.id)?.imageUrl).toBe(PHOTO);
    expect((await cmsPagesPublicApi.getContactPage()).programOptions).toContainEqual({
      slug: product.slug,
      title: product.title,
      servedLocale: "en",
    });
  });
});
