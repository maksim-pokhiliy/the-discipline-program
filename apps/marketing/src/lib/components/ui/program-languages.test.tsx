import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { type ServedProduct } from "@repo/contracts/cms/product";

import { ProductCard, ProductModal } from "@app/lib/components/ui";
import { type ListingLabels, type SiteData } from "@app/lib/site";
import { buildProduct, ENGLISH_PRODUCT, GRID_WORDS } from "@app/test/page-data.fixtures";
import { languageOf, languagesIn } from "@app/test/queries";
import { renderOnSite } from "@app/test/render";
import { ENGLISH_SITE, inEnglish, inUkrainian, UKRAINIAN_SITE } from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const UKRAINIAN_LABELS: ListingLabels = {
  freeLabel: inUkrainian(GRID_WORDS.freeLabel),
  cardActionLabel: inUkrainian(GRID_WORDS.cardActionLabel),
  modalDismissLabel: inUkrainian(GRID_WORDS.modalDismissLabel),
  modalActionLabel: inUkrainian(GRID_WORDS.modalActionLabel),
};
const ENGLISH_LABELS: ListingLabels = {
  freeLabel: inEnglish("Free"),
  cardActionLabel: inEnglish("Learn More"),
  modalDismissLabel: inEnglish("Close"),
  modalActionLabel: inEnglish("Get started"),
};
const UKRAINIAN_PRODUCT = buildProduct();

const ignore = (): void => undefined;

const renderCard = (
  product: ServedProduct,
  labels: ListingLabels,
  sectionLocale: string,
  site: SiteData,
) =>
  renderOnSite(
    <section {...(sectionLocale !== site.locale && { lang: sectionLocale })}>
      <ProductCard
        product={product}
        labels={labels}
        sectionLocale={sectionLocale}
        onAction={ignore}
      />
    </section>,
    site,
  );

const renderDialog = (
  product: ServedProduct,
  labels: ListingLabels,
  sectionLocale: string,
  site: SiteData,
): HTMLElement => {
  renderOnSite(
    <ProductModal
      product={product}
      labels={labels}
      sectionLocale={sectionLocale}
      open
      onClose={ignore}
    />,
    site,
  );

  return screen.getByRole("dialog");
};

const productTexts = ({ title, description, features }: ServedProduct): string[] => [
  title,
  description,
  ...features,
];

const languagesOfTexts = (texts: string[]): (string | null)[] =>
  texts.map((text) => languageOf(screen.getByText(text)));

describe("the language of a program card", () => {
  it("is marked for an English program on a Ukrainian page, its button keeping the page's", () => {
    renderCard(ENGLISH_PRODUCT, UKRAINIAN_LABELS, "uk", UKRAINIAN_SITE);

    expect(languagesOfTexts(productTexts(ENGLISH_PRODUCT))).toEqual(["en", "en", "en"]);
    expect(languageOf(screen.getByText(GRID_WORDS.cardActionLabel)) ?? "uk").toBe("uk");
  });

  it("is marked for a Ukrainian program inside a section served in English", () => {
    renderCard(UKRAINIAN_PRODUCT, ENGLISH_LABELS, "en", UKRAINIAN_SITE);

    expect(languagesOfTexts(productTexts(UKRAINIAN_PRODUCT))).toEqual(["uk", "uk", "uk"]);
    expect(languageOf(screen.getByText("Learn More"))).toBe("en");
  });

  it("is not marked when the program, the section and the page share it", () => {
    const { container } = renderCard(UKRAINIAN_PRODUCT, UKRAINIAN_LABELS, "uk", UKRAINIAN_SITE);

    expect(screen.getByText(UKRAINIAN_PRODUCT.title)).toBeInTheDocument();
    expect(languagesIn(container)).toEqual([]);
  });
});

describe("the language of the program dialog", () => {
  it("is the program's in its title and texts and the grid's in its buttons", () => {
    renderDialog(ENGLISH_PRODUCT, UKRAINIAN_LABELS, "uk", UKRAINIAN_SITE);

    expect(languagesOfTexts(productTexts(ENGLISH_PRODUCT))).toEqual(["en", "en", "en"]);
    expect(languageOf(screen.getByText(GRID_WORDS.modalActionLabel)) ?? "uk").toBe("uk");
  });

  it("is the grid's on the dialog itself when the grid is served in English", () => {
    const dialog = renderDialog(UKRAINIAN_PRODUCT, ENGLISH_LABELS, "en", UKRAINIAN_SITE);

    expect(languageOf(dialog)).toBe("en");
    expect(languageOf(screen.getByText("Get started"))).toBe("en");
    expect(languagesOfTexts(productTexts(UKRAINIAN_PRODUCT))).toEqual(["uk", "uk", "uk"]);
  });

  it("is not marked when the program, the grid and the page share it", () => {
    renderDialog(ENGLISH_PRODUCT, ENGLISH_LABELS, "en", ENGLISH_SITE);

    expect(screen.getByRole("dialog")).toHaveTextContent(ENGLISH_PRODUCT.title);
    expect(languagesIn(document.body)).toEqual([]);
  });
});

describe("the buttons of the program dialog", () => {
  it("are the X and the dismiss button under one name, and the action", () => {
    const dialog = renderDialog(UKRAINIAN_PRODUCT, UKRAINIAN_LABELS, "uk", UKRAINIAN_SITE);

    expect(
      within(dialog).getAllByRole("button", { name: GRID_WORDS.modalDismissLabel }),
    ).toHaveLength(2);
    expect(
      within(dialog).getByRole("button", { name: GRID_WORDS.modalActionLabel }),
    ).toBeInTheDocument();
    expect(within(dialog).getAllByRole("button")).toHaveLength(3);
  });
});
