import { describe, expect, it, vi } from "vitest";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";
import { PageSlug } from "@repo/contracts/cms/pages";

import { applyChromeSeed, type ChromeSeedWriter } from "./site-chrome-seed-apply";
import { classifyChromeSeed } from "./site-chrome-seed-classify";
import { type StoredSection } from "./site-chrome-seed-plan";

const FOOTER = "site:footer";

const savedMeanwhile: StoredSection = {
  pageSlug: PageSlug.SITE,
  section: FOOTER,
  locale: DEFAULT_LOCALE_CODE,
  data: { tagline: "Saved meanwhile" },
  isActive: true,
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

const writer = (overrides: Partial<ChromeSeedWriter> = {}): ChromeSeedWriter => ({
  readSection: vi.fn<ChromeSeedWriter["readSection"]>().mockResolvedValue(null),
  createLanguage: vi.fn<ChromeSeedWriter["createLanguage"]>().mockResolvedValue(undefined),
  writeSection: vi.fn<ChromeSeedWriter["writeSection"]>().mockResolvedValue(undefined),
  ...overrides,
});

const emptyPlan = () => classifyChromeSeed({ language: null, sections: [] });

describe("applyChromeSeed", () => {
  it("leaves the translation alone when its English section was saved meanwhile", async () => {
    const { outcomes, failure } = await applyChromeSeed(
      writer({
        readSection: async ({ section, locale }) =>
          section === FOOTER && locale === DEFAULT_LOCALE_CODE ? savedMeanwhile : null,
      }),
      emptyPlan(),
    );

    expect(failure).toBeNull();
    expect(
      outcomes.filter(({ write }) => write.address.section === FOOTER).map(({ status }) => status),
    ).toEqual(["changed", "english-skipped"]);
    expect(outcomes.filter(({ status }) => status === "written")).toHaveLength(6);
  });

  it("writes no section when the language cannot be created", async () => {
    const cause = new Error("Synthetic create failure");
    const writeSection = vi.fn<ChromeSeedWriter["writeSection"]>();
    const result = await applyChromeSeed(
      writer({ createLanguage: () => Promise.reject(cause), writeSection }),
      emptyPlan(),
    );

    expect(result).toMatchObject({ isLanguageReady: false, failure: { cause } });
    expect(new Set(result.outcomes.map(({ status }) => status))).toEqual(new Set(["not-reached"]));
    expect(writeSection).not.toHaveBeenCalled();
  });

  it("stops at the first failed write and names what it did not reach", async () => {
    const writeSection = vi
      .fn<ChromeSeedWriter["writeSection"]>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Synthetic write failure"));
    const { outcomes } = await applyChromeSeed(writer({ writeSection }), emptyPlan());

    expect(outcomes.slice(0, 3).map(({ status }) => status)).toEqual([
      "written",
      "failed",
      "not-reached",
    ]);
    expect(writeSection).toHaveBeenCalledTimes(2);
  });
});
