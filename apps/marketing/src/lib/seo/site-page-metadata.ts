import { type Metadata } from "next";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type PublicPageSlug } from "@repo/contracts/cms/pages";

export type PageSeo = Readonly<{
  title?: string | undefined;
  description?: string | undefined;
}> | null;

export type SitePageMetadataInput = {
  slug: PublicPageSlug;
  locale: LocaleCode;
  seo: PageSeo;
};

export const sitePageMetadata = (_input: SitePageMetadataInput): Metadata => {
  throw new Error("sitePageMetadata is not implemented");
};
