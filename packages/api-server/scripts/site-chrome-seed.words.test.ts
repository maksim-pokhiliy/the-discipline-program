import { describe, expect, it } from "vitest";

import { PageSlug, SECTION_DEFAULTS } from "@repo/contracts/cms/pages";

import {
  applySeed,
  readRow,
  setupChromeSeedState,
  storeSection,
  storeUkrainian,
  textOf,
  UK,
} from "./__fixtures__/site-chrome-seed-stand";
import {
  CHROME_UK,
  CONTACT_MESSAGES_EN,
  CONTACT_MESSAGES_UK,
  GRID_LABELS_EN,
  GRID_LABELS_UK,
} from "./__fixtures__/site-chrome-seed-strings";

const SECTIONS_WITH_NEW_WORDS = [
  {
    pageSlug: PageSlug.STOREFRONT,
    section: "storefront:grid",
    content: { title: "Own programs", subtitle: "Own subtitle" },
    english: GRID_LABELS_EN,
    ukrainian: GRID_LABELS_UK,
  },
  {
    pageSlug: PageSlug.HOME,
    section: "home:storefront",
    content: {
      title: "Own preview",
      subtitle: "Own",
      buttonText: "All",
      buttonHref: "/storefront",
    },
    english: GRID_LABELS_EN,
    ukrainian: GRID_LABELS_UK,
  },
  {
    pageSlug: PageSlug.CONTACT,
    section: "contact:form",
    content: { title: "Own form", submitLabel: "Own send", fieldLabels: { name: "Own name" } },
    english: CONTACT_MESSAGES_EN,
    ukrainian: CONTACT_MESSAGES_UK,
  },
] as const;

describe("runChromeSeed over content the coach has", () => {
  setupChromeSeedState();

  it.each(SECTIONS_WITH_NEW_WORDS)(
    "adds the new words to an English $section, keeps the rest, and leaves its Ukrainian a draft",
    async ({ pageSlug, section, content, english, ukrainian }) => {
      await storeSection(pageSlug, section, content);

      await applySeed();

      expect(await readRow(section)).toMatchObject({ isActive: true });
      expect((await readRow(section))?.data).toStrictEqual({ ...content, ...english });

      const translation = await readRow(section, UK);

      expect(translation?.isActive).toBe(false);
      expect(translation?.data).toMatchObject(ukrainian);
      expect(Object.keys(translation?.data ?? {}).sort()).toEqual(
        [...Object.keys(ukrainian), ...("buttonHref" in content ? ["buttonHref"] : [])].sort(),
      );
    },
  );

  it("ends a fully translated grid live, with the coach's own words untouched", async () => {
    const words = { title: "Власні програми", subtitle: "Власний підзаголовок" };

    await storeUkrainian();
    await storeSection(PageSlug.STOREFRONT, "storefront:grid", { title: "T", subtitle: "S" });
    await storeSection(PageSlug.STOREFRONT, "storefront:grid", words, { locale: UK });

    await applySeed();

    expect(await readRow("storefront:grid", UK)).toMatchObject({
      data: { ...words, ...GRID_LABELS_UK },
      isActive: true,
    });
  });

  it.each([
    { state: "absent", stored: null },
    { state: "empty", stored: {} },
  ])(
    "skips both languages of a grid, a preview and a contact form that are $state in English",
    async ({ stored }) => {
      for (const { pageSlug, section } of SECTIONS_WITH_NEW_WORDS) {
        if (stored !== null) {
          await storeSection(pageSlug, section, stored);
        }
      }

      const before = await Promise.all(
        SECTIONS_WITH_NEW_WORDS.map(({ section }) => readRow(section)),
      );
      const result = await applySeed();

      for (const [index, { section }] of SECTIONS_WITH_NEW_WORDS.entries()) {
        expect(textOf(result)).toContain(section);
        expect(await readRow(section)).toEqual(before[index]);
        expect(await readRow(section, UK)).toBeNull();
      }
      expect(textOf(result)).toMatch(/the English section has no content yet/i);
      expect((await readRow("site:footer", UK))?.data).toStrictEqual(CHROME_UK["site:footer"]);
    },
  );

  it("never changes a word that holds a value, in either language, and never prints it", async () => {
    const english = {
      ...SECTION_DEFAULTS["site:footer"],
      tagline: "Own English tagline",
      originLabel: "Own English origin",
    };
    const ukrainian = { tagline: "Власне гасло", originLabel: "Власне походження" };

    await storeUkrainian();
    await storeSection(PageSlug.SITE, "site:footer", english);
    await storeSection(PageSlug.SITE, "site:footer", ukrainian, { locale: UK, isActive: false });

    const result = await applySeed();

    expect((await readRow("site:footer"))?.data).toStrictEqual(english);
    expect(await readRow("site:footer", UK)).toMatchObject({
      data: { ...CHROME_UK["site:footer"], ...ukrainian },
      isActive: true,
    });
    expect(textOf(result)).toMatch(/the word already holds a value/i);
    for (const stored of [...Object.values(ukrainian), english.tagline, english.originLabel]) {
      expect(textOf(result)).not.toContain(stored);
    }
  });

  it("writes only the new word into a stored English footer and leaves its own words", async () => {
    const stored = { tagline: "Own tagline", subcopy: "Own subcopy", rightsLabel: "Own rights" };

    await storeSection(PageSlug.SITE, "site:footer", stored);

    await applySeed();

    expect((await readRow("site:footer"))?.data).toStrictEqual({
      ...stored,
      originLabel: "Created in Ukraine.",
    });
  });
});
