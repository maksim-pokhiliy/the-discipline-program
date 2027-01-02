import { describe, expect, it } from "vitest";

import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import { PageSlug, SECTION_DEFAULTS, type SectionSchemaKey } from "@repo/contracts/cms/pages";

import { classifyChromeSeed } from "./site-chrome-seed-classify";
import { REASONS, type SectionPlan, type StoredSection } from "./site-chrome-seed-plan";
import { SEED_LANGUAGE } from "./site-chrome-seed-words";

const UK = SEED_LANGUAGE.code;
const GRID = "storefront:grid";
const FOOTER = "site:footer";
const GRID_CONTENT = { title: "Programs", subtitle: "Pick one" };

const stored = (
  section: SectionSchemaKey,
  data: StoredSection["data"],
  locale: LocaleCode = DEFAULT_LOCALE_CODE,
  isActive = true,
): StoredSection => ({
  pageSlug: section === GRID ? PageSlug.STOREFRONT : PageSlug.SITE,
  section,
  locale,
  data,
  isActive,
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
});

const planOf = (
  sections: readonly StoredSection[],
  section: SectionSchemaKey,
  locale: LocaleCode,
): SectionPlan => {
  const planned = classifyChromeSeed({ language: null, sections }).sections.find(
    ({ address }) => address.section === section && address.locale === locale,
  );

  if (planned === undefined) {
    throw new Error(`no plan for ${section} in ${locale}`);
  }

  return planned;
};

const reasonsOf = ({ words }: SectionPlan): readonly string[] =>
  words.map((word) => (word.outcome === "write" ? "write" : word.reason));

describe("classifyChromeSeed", () => {
  it("fills the empty row the editor scaffolds, and ends it as a draft", () => {
    const plan = planOf([stored(GRID, GRID_CONTENT), stored(GRID, {}, UK)], GRID, UK);

    expect(new Set(reasonsOf(plan))).toEqual(new Set(["write"]));
    expect(plan.endsLive).toBe(false);
  });

  it("leaves the translation of a switched-off English section alone when its words are complete", () => {
    const footer = stored(FOOTER, { ...SECTION_DEFAULTS[FOOTER] }, DEFAULT_LOCALE_CODE, false);

    expect(new Set(reasonsOf(planOf([footer], FOOTER, UK)))).toEqual(
      new Set([REASONS.englishSwitchedOff]),
    );
  });

  it("leaves the translation alone when the English words it needs were not written", () => {
    const footer = stored(FOOTER, { tagline: "Own" }, DEFAULT_LOCALE_CODE, false);
    const plan = planOf([footer], FOOTER, UK);

    expect(new Set(reasonsOf(plan))).toEqual(new Set([REASONS.englishWriteSkipped]));
    expect(plan.payload).toBeNull();
  });

  it("skips a word whose English the coach has left blank", () => {
    const { words } = planOf([stored(FOOTER, { tagline: "Own" })], FOOTER, UK);

    expect(words).toEqual([
      { field: "tagline", outcome: "write" },
      { field: "subcopy", outcome: "skipped", reason: REASONS.noEnglishWord },
      { field: "rightsLabel", outcome: "skipped", reason: REASONS.noEnglishWord },
      { field: "originLabel", outcome: "write" },
    ]);
  });

  it("leaves a translation it cannot read as it is", () => {
    const plan = planOf([stored(FOOTER, { tagline: 42 }, UK)], FOOTER, UK);

    expect(new Set(reasonsOf(plan))).toEqual(new Set([REASONS.unreadable]));
    expect(plan.payload).toBeNull();
  });
});
