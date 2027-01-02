import { type LocaleCode } from "@repo/contracts/cms/locale";
import { PAGE_SECTIONS_MAP, type PageSlug, type SectionSchemaKey } from "@repo/contracts/cms/pages";
import { blobImageUrlSchema } from "@repo/contracts/common";

import { prisma } from "../../../db/client";
import { type TxClient } from "../../../db/tx";
import { asJsonRecord } from "../../../utils";
import { type DeleteImage, reportUndeletedImage } from "../product/photo-cleanup";

export type SectionAddress = { pageSlug: PageSlug; section: SectionSchemaKey; locale: LocaleCode };

const namesFile = (value: unknown, url: string): boolean => {
  if (typeof value === "string") {
    return value.includes(url);
  }

  return (
    typeof value === "object" &&
    value !== null &&
    Object.values(value).some((nested) => namesFile(nested, url))
  );
};

const isFileNamed = async (url: string): Promise<boolean> => {
  const rows = await prisma.marketingPageSection.findMany({ select: { data: true } });

  return rows.some((row) => namesFile(row.data, url));
};

export const readDeletableImage = async (
  tx: TxClient,
  address: SectionAddress,
): Promise<string | null> => {
  if (address.section !== PAGE_SECTIONS_MAP.about.personal) {
    return null;
  }

  const row = await tx.marketingPageSection.findUnique({
    where: { pageSlug_section_locale: address },
    select: { data: true },
  });
  const image = blobImageUrlSchema.safeParse(asJsonRecord(row?.data ?? null)?.image);

  return image.success ? image.data : null;
};

export const deleteUnnamedImage = async (
  deleteImage: DeleteImage,
  address: SectionAddress,
  previousImage: string | null,
): Promise<void> => {
  if (previousImage === null) {
    return;
  }

  try {
    if (!(await isFileNamed(previousImage))) {
      await deleteImage(previousImage);
    }
  } catch (error) {
    reportUndeletedImage(error, previousImage, { area: "cms.pages.image", ...address });
  }
};
