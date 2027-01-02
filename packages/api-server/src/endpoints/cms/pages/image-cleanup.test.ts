import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";
import { PAGE_SECTIONS_MAP, PageSlug } from "@repo/contracts/cms/pages";

import { prisma } from "../../../db/client";
import { defaultMonitoring } from "../../../infrastructure/monitoring";
import { type DeleteImage } from "../product/photo-cleanup";

import { deleteUnnamedImage } from "./image-cleanup";

const PHOTO = "https://synthetic.public.blob.vercel-storage.com/marketing/coach.jpg";
const ADDRESS = {
  pageSlug: PageSlug.ABOUT,
  section: PAGE_SECTIONS_MAP.about.personal,
  locale: DEFAULT_LOCALE_CODE,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("deleteUnnamedImage", () => {
  it("keeps the file and warns once when the stored sections cannot be looked at", async () => {
    const failure = new Error("Synthetic read failure");
    const deleteImage = vi.fn<DeleteImage>();
    const warnings = vi.spyOn(defaultMonitoring, "captureException").mockReturnValue("captured");

    vi.spyOn(prisma.marketingPageSection, "findMany").mockRejectedValue(failure);

    await expect(deleteUnnamedImage(deleteImage, ADDRESS, PHOTO)).resolves.toBeUndefined();

    expect(deleteImage).not.toHaveBeenCalled();
    expect(warnings).toHaveBeenCalledExactlyOnceWith(failure, {
      level: "warning",
      tags: { area: "cms.pages.image", ...ADDRESS },
      extra: { imageUrl: PHOTO },
    });
  });

  it("looks at nothing when the section named no uploaded file", async () => {
    const look = vi.spyOn(prisma.marketingPageSection, "findMany");

    await deleteUnnamedImage(vi.fn<DeleteImage>(), ADDRESS, null);

    expect(look).not.toHaveBeenCalled();
  });
});
