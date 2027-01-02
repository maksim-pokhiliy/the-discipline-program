import { describe, expect, it } from "vitest";

import { PageSlug, SECTION_DEFAULTS } from "@repo/contracts/cms/pages";

import {
  applySeed,
  readRow,
  runSeed,
  setupChromeSeedState,
  storeSection,
  storeUkrainian,
  textOf,
  UK,
} from "./__fixtures__/site-chrome-seed-stand";
import { CHROME_UK, GRID_LABELS_EN } from "./__fixtures__/site-chrome-seed-strings";

const OLD_FOOTER = { tagline: "Own tagline", subcopy: "Own subcopy", rightsLabel: "Own rights" };
const EARLIER = new Date("2026-01-01T00:00:00.000Z");
const LATER = new Date("2026-02-01T00:00:00.000Z");

describe("runChromeSeed over a section it must not write", () => {
  setupChromeSeedState();

  it("leaves a switched-off English section switched off and says why", async () => {
    await storeSection(PageSlug.SITE, "site:footer", OLD_FOOTER, { isActive: false });

    const before = await readRow("site:footer");
    const result = await applySeed();

    expect(await readRow("site:footer")).toEqual(before);
    expect(textOf(result)).toMatch(/the English section is switched off/i);
    expect((await readRow("site:errors", UK))?.data).toStrictEqual(CHROME_UK["site:errors"]);
  });

  it("leaves a section it cannot read as it is and says why", async () => {
    await storeSection(PageSlug.SITE, "site:footer", { tagline: 42 });

    const before = await readRow("site:footer");
    const result = await applySeed();

    expect(await readRow("site:footer")).toEqual(before);
    expect(textOf(result)).toMatch(/the stored section cannot be read/i);
    expect((await readRow("site:errors", UK))?.data).toStrictEqual(CHROME_UK["site:errors"]);
  });

  it("leaves a live translation alone when the write would turn it into a draft", async () => {
    const content = { title: "Programs", subtitle: "Written after the translation" };

    await storeUkrainian();
    await storeSection(PageSlug.STOREFRONT, "storefront:grid", content);
    await storeSection(
      PageSlug.STOREFRONT,
      "storefront:grid",
      { title: "Програми" },
      { locale: UK },
    );

    const before = await readRow("storefront:grid", UK);
    const result = await applySeed();

    expect(before?.isActive).toBe(true);
    expect(await readRow("storefront:grid", UK)).toEqual(before);
    expect((await readRow("storefront:grid"))?.data).toStrictEqual({
      ...content,
      ...GRID_LABELS_EN,
    });
    expect(textOf(result)).toMatch(/a live translation would become a draft/i);
  });

  it("names a translation that stood behind a newer English section", async () => {
    await storeUkrainian();
    await storeSection(PageSlug.SITE, "site:errors", SECTION_DEFAULTS["site:errors"], {
      updatedAt: LATER,
    });
    await storeSection(
      PageSlug.SITE,
      "site:errors",
      { notFoundTitle: "Власна назва" },
      { locale: UK, updatedAt: EARLIER },
    );

    expect(textOf(await runSeed())).toMatch(/English is newer/i);

    await storeSection(
      PageSlug.SITE,
      "site:errors",
      { notFoundTitle: "Власна назва" },
      { locale: UK, updatedAt: LATER },
    );

    expect(textOf(await runSeed())).not.toMatch(/English is newer/i);
  });
});
