import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type LocaleCode, type PublicLocale } from "@repo/contracts/cms/locale";
import {
  type HomePageData,
  PageSlug,
  type PublicPageSlug,
  type SitePageData,
} from "@repo/contracts/cms/pages";
import { NotFoundError } from "@repo/errors";

import {
  readPagesApi,
  readPageSeo,
  readSite,
  requirePageLocale,
  resolvePageLocale,
} from "@app/lib/site/server";
import { clearCookies, setCookie } from "@app/test/cookies";
import { failureOf, isNotFoundSignal } from "@app/test/next-signals";
import {
  NEVER_SIGNED,
  openPreviewOf,
  PREVIEW_COOKIE,
  watchLog,
  WRONG_PASSES,
} from "@app/test/preview";
import { ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE } from "@app/test/site.fixtures";

type PreviewCatalog = { languages: PublicLocale[]; previewed: PublicLocale | null };
type ReadSitePage = (locale: LocaleCode) => Promise<SitePageData>;
type ReadSeo = (slug: PublicPageSlug, locale: LocaleCode) => Promise<HomePageData["seo"]>;

const { publicPages, previewPages, getEnabledLocales, getCatalog } = vi.hoisted(() => ({
  publicPages: { getSitePage: vi.fn<ReadSitePage>(), getPageSeo: vi.fn<ReadSeo>() },
  previewPages: { getSitePage: vi.fn<ReadSitePage>(), getPageSeo: vi.fn<ReadSeo>() },
  getEnabledLocales: vi.fn<() => Promise<PublicLocale[]>>(),
  getCatalog: vi.fn<(code: LocaleCode) => Promise<PreviewCatalog>>(),
}));

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/api-server/cms", () => ({
  cmsLocalePublicApi: { getEnabledLocales },
  cmsLocalePreviewApi: { getCatalog },
  cmsPagesPublicApi: publicPages,
  cmsPagesPreviewApi: previewPages,
}));

const LIMIT_MS = 5_000;
const FRENCH_LANGUAGE: PublicLocale = { code: "fr", name: "Français" };
const ENABLED = [ENGLISH_LANGUAGE, FRENCH_LANGUAGE];
const WHILE_OFF: PreviewCatalog = {
  languages: [ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE, FRENCH_LANGUAGE],
  previewed: UKRAINIAN_LANGUAGE,
};
const SWITCHED_ON: PreviewCatalog = { ...WHILE_OFF, previewed: null };
const GONE: PreviewCatalog = { languages: ENABLED, previewed: null };

const sitePageOf = (originLabel: string, locale: LocaleCode): SitePageData => ({
  navigation: null,
  footer: { originLabel },
  leadForm: null,
  errors: null,
  servedLocales: { navigation: null, footer: locale, leadForm: null, errors: null },
});

const hang = (): Promise<never> => new Promise(() => undefined);

const originOf = async (locale: LocaleCode): Promise<string> =>
  (await readSite(locale)).chrome.footer.words.originLabel.text;

const expectNotFound = async (segment: string): Promise<void> => {
  const failure = await failureOf(() => requirePageLocale(segment));

  expect(isNotFoundSignal(failure), String(failure)).toBe(true);
};

const expectServedAsToAVisitor = async (): Promise<void> => {
  await expectNotFound("uk");
  await expect(resolvePageLocale("uk")).resolves.toBe("en");
  await expect(originOf("en")).resolves.toBe("from the public readers in en");
  await expect(readSite("en")).resolves.toMatchObject({ languages: ENABLED });
  await expect(readPageSeo(PageSlug.ABOUT, "en")).resolves.toMatchObject({ title: "public en" });

  for (const read of [getCatalog, previewPages.getSitePage, previewPages.getPageSeo]) {
    expect(read).not.toHaveBeenCalled();
  }
};

beforeEach(() => {
  clearCookies();
  watchLog();
  getEnabledLocales.mockReset().mockResolvedValue(ENABLED);
  getCatalog.mockReset().mockResolvedValue(WHILE_OFF);
  publicPages.getSitePage
    .mockReset()
    .mockImplementation(async (locale) =>
      sitePageOf(`from the public readers in ${locale}`, locale),
    );
  previewPages.getSitePage
    .mockReset()
    .mockImplementation(async (locale) =>
      sitePageOf(`from the readers of a preview in ${locale}`, locale),
    );
  publicPages.getPageSeo
    .mockReset()
    .mockImplementation(async (_slug, locale) => ({ title: `public ${locale}`, description: "D" }));
  previewPages.getPageSeo.mockReset().mockImplementation(async (_slug, locale) => ({
    title: `preview ${locale}`,
    description: "D",
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the site with a pass for a language that is off", () => {
  beforeEach(() => {
    openPreviewOf("uk");
  });

  it("serves the addresses of that language", async () => {
    await expect(requirePageLocale("uk")).resolves.toBe("uk");
    await expect(resolvePageLocale("uk")).resolves.toBe("uk");
    expect(getCatalog).toHaveBeenCalledWith("uk");
  });

  it.each(["uk", "en"])("lists it in its place among the languages in %s", async (locale) => {
    await expect(readSite(locale)).resolves.toMatchObject({ languages: WHILE_OFF.languages });
  });

  it("takes the words and the metadata of that language from the readers of a preview", async () => {
    await expect(originOf("uk")).resolves.toBe("from the readers of a preview in uk");
    await expect(readPageSeo(PageSlug.ABOUT, "uk")).resolves.toMatchObject({ title: "preview uk" });
    expect(previewPages.getPageSeo).toHaveBeenCalledWith(PageSlug.ABOUT, "uk");
    expect(publicPages.getSitePage).not.toHaveBeenCalled();
    expect(publicPages.getPageSeo).not.toHaveBeenCalled();
  });

  it.each(["en", "fr"])("takes everything in %s from the public readers", async (locale) => {
    await expect(originOf(locale)).resolves.toBe(`from the public readers in ${locale}`);
    await expect(readPageSeo(PageSlug.ABOUT, locale)).resolves.toMatchObject({
      title: `public ${locale}`,
    });
    expect(previewPages.getSitePage).not.toHaveBeenCalled();
    expect(previewPages.getPageSeo).not.toHaveBeenCalled();
  });

  it("keeps another language that is off not found", async () => {
    await expectNotFound("pl");
    await expect(resolvePageLocale("pl")).resolves.toBe("en");
  });

  it("serves the language to everybody once it is switched on", async () => {
    getCatalog.mockResolvedValue(SWITCHED_ON);

    await expect(requirePageLocale("uk")).resolves.toBe("uk");
  });

  it("answers not found once the language is deleted", async () => {
    getCatalog.mockResolvedValue(GONE);

    await expectNotFound("uk");
    await expect(resolvePageLocale("uk")).resolves.toBe("en");
  });

  it("gives the chrome up after 5 seconds when neither read answers, and not after 10", async () => {
    vi.useFakeTimers();
    getCatalog.mockImplementation(hang);
    previewPages.getSitePage.mockImplementation(hang);

    const read = readSite("uk");
    const answer = vi.fn<(site: unknown) => void>();

    void read.then(answer);
    await vi.advanceTimersByTimeAsync(LIMIT_MS);

    expect(answer).toHaveBeenCalledWith(expect.objectContaining({ locale: "uk", languages: [] }));
  });

  it("leaves the page its default metadata when the section of the preview cannot be read", async () => {
    previewPages.getPageSeo.mockRejectedValue(new NotFoundError("Synthetic refusal"));

    await expect(readPageSeo(PageSlug.ABOUT, "uk")).resolves.toBeNull();
  });
});

describe("the readers of the pages", () => {
  it("are those of a preview for the previewed language alone", async () => {
    openPreviewOf("uk");

    expect(await readPagesApi("uk")).toBe(previewPages);
    expect(await readPagesApi("en")).toBe(publicPages);
    expect(await readPagesApi("pl")).toBe(publicPages);
  });

  it("are the public ones without a pass", async () => {
    expect(await readPagesApi("uk")).toBe(publicPages);
  });
});

describe("the site for a visitor", () => {
  it("is the public one without a cookie", async () => {
    await expectServedAsToAVisitor();
  });

  it.each(NEVER_SIGNED)("is the public one when the cookie holds %s", async (_name, make) => {
    setCookie(PREVIEW_COOKIE, make());

    await expectServedAsToAVisitor();
  });

  it.each(WRONG_PASSES)("is the public one when the cookie is %s", async (_name, make) => {
    setCookie(PREVIEW_COOKIE, make());

    await expectServedAsToAVisitor();
  });
});
