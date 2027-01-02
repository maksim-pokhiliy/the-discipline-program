import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import { PAGE_SECTIONS_MAP, PageSlug } from "@repo/contracts/cms/pages";

import { defaultMonitoring } from "../../../infrastructure/monitoring";
import { cleanupRaw } from "../../../test/helpers";
import { seedLocaleCatalog, UKRAINIAN } from "../locale/__fixtures__/locale-catalog";

import {
  captureMarketingPagesState,
  clearMarketingPagesState,
  type MarketingPagesState,
  restoreMarketingPagesState,
} from "./__fixtures__/marketing-pages-state";
import { readTranslationRow, seedTranslationRow } from "./__fixtures__/translation-rows";
import { createCmsPagesAdminApi } from "./admin";

const PERSONAL = PAGE_SECTIONS_MAP.about.personal;
const HOME_HERO = PAGE_SECTIONS_MAP.home.hero;
const BLOB = "https://synthetic.public.blob.vercel-storage.com/marketing";
const OLD_PHOTO = `${BLOB}/old-coach.jpg`;
const NEW_PHOTO = `${BLOB}/new-coach.jpg`;
const WORDS = { title: "The coach", name: "Coach" };
const UK_WORDS = { title: "Тренер", name: "Ім’я тренера" };
const WORD_POSTGRES_REFUSES = "\u0000";

const deleteImage = vi.fn<(url: string) => Promise<unknown>>();
const api = createCmsPagesAdminApi({ deleteImage });

const savePersonal = (
  data: { title?: string; name?: string; image?: string },
  locale: LocaleCode = DEFAULT_LOCALE_CODE,
): Promise<void> =>
  api.updateSection({ pageSlug: PageSlug.ABOUT, section: PERSONAL, data, locale });

const readPersonal = (locale: LocaleCode = DEFAULT_LOCALE_CODE) =>
  readTranslationRow(PageSlug.ABOUT, PERSONAL, locale);

describe("the file of the personal image after a save", () => {
  let snapshot: MarketingPagesState;

  beforeAll(async () => {
    snapshot = await captureMarketingPagesState();
    await clearMarketingPagesState();
    await seedLocaleCatalog();
  });

  beforeEach(async () => {
    await cleanupRaw.marketingPageSection.deleteMany();
    await seedTranslationRow(PageSlug.ABOUT, PERSONAL, { ...WORDS, image: OLD_PHOTO });
    deleteImage.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await restoreMarketingPagesState(snapshot);
  });

  it.each([
    { change: "left out", data: WORDS },
    { change: "emptied", data: { ...WORDS, image: "" } },
    { change: "replaced", data: { ...WORDS, image: NEW_PHOTO } },
  ])(
    "deletes the old file once when the image is $change, after the row is stored",
    async ({ data }) => {
      const storedAtDeletion: unknown[] = [];

      deleteImage.mockImplementation(async () => {
        storedAtDeletion.push((await readPersonal())?.data);
      });

      await savePersonal(data);

      expect(deleteImage).toHaveBeenCalledExactlyOnceWith(OLD_PHOTO);
      expect(storedAtDeletion).toEqual([data]);
    },
  );

  it.each([
    { state: "live", isActive: true },
    { state: "draft", isActive: false },
  ])(
    "keeps the file while a $state translation names it and deletes it when that translation drops it",
    async ({ isActive }) => {
      await seedTranslationRow(
        PageSlug.ABOUT,
        PERSONAL,
        { ...UK_WORDS, image: OLD_PHOTO },
        UKRAINIAN.code,
        isActive,
      );

      await savePersonal(WORDS);

      const callsAfterEnglishSave = deleteImage.mock.calls.length;

      await savePersonal(UK_WORDS, UKRAINIAN.code);

      expect(callsAfterEnglishSave).toBe(0);
      expect((await readPersonal(UKRAINIAN.code))?.data).toEqual(UK_WORDS);
      expect(deleteImage).toHaveBeenCalledExactlyOnceWith(OLD_PHOTO);
    },
  );

  it.each([
    { state: "a live section", isActive: true },
    { state: "a switched-off section", isActive: false },
  ])("keeps the file while $state of another page names it", async ({ isActive }) => {
    await seedTranslationRow(
      PageSlug.HOME,
      HOME_HERO,
      { title: "Home", backgroundImage: OLD_PHOTO },
      DEFAULT_LOCALE_CODE,
      isActive,
    );

    await savePersonal(WORDS);

    expect(deleteImage).not.toHaveBeenCalled();
  });

  it("deletes nothing when the image stays", async () => {
    await savePersonal({ ...WORDS, title: "Another title", image: OLD_PHOTO });

    expect(deleteImage).not.toHaveBeenCalled();
  });

  it.each(["/images/pages/about/personal.png", "https://images.example.com/coach.jpg", ""])(
    "never deletes an address outside the upload storage: %j",
    async (image) => {
      await seedTranslationRow(PageSlug.ABOUT, PERSONAL, { ...WORDS, image });

      await savePersonal({ ...WORDS, image: NEW_PHOTO });

      expect(deleteImage).not.toHaveBeenCalled();
    },
  );

  it.each([
    { change: "replaced", data: { title: "Home", backgroundImage: NEW_PHOTO } },
    { change: "removed", data: { title: "Home", backgroundImage: "" } },
  ])("leaves the file of a hero background in storage when it is $change", async ({ data }) => {
    await cleanupRaw.marketingPageSection.deleteMany();
    await seedTranslationRow(PageSlug.HOME, HOME_HERO, {
      title: "Home",
      backgroundImage: OLD_PHOTO,
    });

    await api.updateSection({ pageSlug: PageSlug.HOME, section: HOME_HERO, data });

    expect(deleteImage).not.toHaveBeenCalled();
  });

  it("stores the row and warns once when the file cannot be deleted", async () => {
    const failure = new Error("Synthetic storage failure");
    const warnings = vi.spyOn(defaultMonitoring, "captureException").mockReturnValue("captured");

    deleteImage.mockRejectedValue(failure);

    await expect(savePersonal(WORDS)).resolves.toBeUndefined();

    expect(warnings).toHaveBeenCalledExactlyOnceWith(
      failure,
      expect.objectContaining({
        level: "warning",
        tags: expect.objectContaining({ area: "cms.pages.image" }),
      }),
    );
    expect((await readPersonal())?.data).toEqual(WORDS);
  });

  it("deletes nothing when the save fails", async () => {
    await expect(savePersonal({ title: WORD_POSTGRES_REFUSES })).rejects.toThrow();

    expect(deleteImage).not.toHaveBeenCalled();
    expect((await readPersonal())?.data).toEqual({ ...WORDS, image: OLD_PHOTO });
  });
});
