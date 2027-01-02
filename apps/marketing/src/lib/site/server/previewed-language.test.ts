import { beforeEach, describe, expect, it, vi } from "vitest";

import { type LocaleCode, type PublicLocale } from "@repo/contracts/cms/locale";
import { logger } from "@repo/shared";

import { readPreviewedLanguage, readSite } from "@app/lib/site/server";
import { clearCookies } from "@app/test/cookies";
import { openPreviewOf, watchLog } from "@app/test/preview";
import { ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE } from "@app/test/site.fixtures";

type PreviewCatalog = { languages: PublicLocale[]; previewed: PublicLocale | null };

const { getCatalog, getEnabledLocales } = vi.hoisted(() => ({
  getCatalog: vi.fn<(code: LocaleCode) => Promise<PreviewCatalog>>(),
  getEnabledLocales: vi.fn<() => Promise<PublicLocale[]>>(),
}));

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/api-server/cms", () => {
  const pages = {
    getSitePage: async () => ({
      navigation: null,
      footer: null,
      leadForm: null,
      errors: null,
      servedLocales: { navigation: null, footer: null, leadForm: null, errors: null },
    }),
  };

  return {
    cmsLocalePublicApi: { getEnabledLocales },
    cmsLocalePreviewApi: { getCatalog },
    cmsPagesPublicApi: pages,
    cmsPagesPreviewApi: pages,
  };
});

const previewOf = (previewed: PublicLocale): PreviewCatalog => ({
  languages: [ENGLISH_LANGUAGE, previewed],
  previewed,
});

beforeEach(() => {
  vi.restoreAllMocks();
  clearCookies();
  getEnabledLocales.mockReset().mockResolvedValue([ENGLISH_LANGUAGE]);
  getCatalog.mockReset().mockResolvedValue(previewOf(UKRAINIAN_LANGUAGE));
});

describe("the name of the language that is previewed", () => {
  it("is the English one", async () => {
    openPreviewOf("uk");

    await expect(readPreviewedLanguage()).resolves.toBe("Ukrainian");
  });

  it("is the one of the catalog for a code without an English name", async () => {
    getCatalog.mockResolvedValue(previewOf({ code: "zz", name: "Synthetic language" }));
    openPreviewOf("zz");

    await expect(readPreviewedLanguage()).resolves.toBe("Synthetic language");
  });

  it("is none without a pass, and the catalog of a preview is not asked", async () => {
    await expect(readPreviewedLanguage()).resolves.toBeNull();
    expect(getCatalog).not.toHaveBeenCalled();
  });

  it.each([
    ["was switched on", [ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE]],
    ["was deleted", [ENGLISH_LANGUAGE]],
  ])("is none once the language %s", async (_name, languages) => {
    getCatalog.mockResolvedValue({ languages, previewed: null });
    openPreviewOf("uk");

    await expect(readPreviewedLanguage()).resolves.toBeNull();
  });

  it("is none when the catalog cannot be read, and the render logs that once", async () => {
    watchLog();
    getCatalog.mockRejectedValue(new Error("Synthetic catalog failure"));
    openPreviewOf("uk");

    await expect(readPreviewedLanguage()).resolves.toBeNull();
    await expect(readSite("uk")).resolves.toMatchObject({ languages: [] });
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      "marketing.site.chrome_unavailable",
      expect.objectContaining({ locale: "uk" }),
    );
  });
});
