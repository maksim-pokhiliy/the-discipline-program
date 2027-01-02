import { type Metadata } from "next";

import { type LocaleCode } from "@repo/contracts/cms/locale";

import { notFoundMetadata } from "@app/lib/seo";
import { readSite } from "@app/lib/site/server";

export const readNotFoundMetadata = async (locale: LocaleCode): Promise<Metadata> => {
  const { chrome } = await readSite(locale);

  return notFoundMetadata(chrome.errors.words.notFoundTitle.text);
};
