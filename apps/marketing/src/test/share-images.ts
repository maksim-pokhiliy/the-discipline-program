import { type Metadata } from "next";

import { TEST_SITE_URL } from "./mocks";

type ShareImages = NonNullable<Metadata["openGraph"]>["images"];
type ShareImage = Exclude<NonNullable<ShareImages>, unknown[]>;

const addressOf = (image: ShareImage): string => {
  const address = typeof image === "string" || image instanceof URL ? image : image.url;

  return new URL(address, TEST_SITE_URL).pathname;
};

export const shareImagePaths = (images: ShareImages): string[] =>
  [images ?? []].flat().map(addressOf);
