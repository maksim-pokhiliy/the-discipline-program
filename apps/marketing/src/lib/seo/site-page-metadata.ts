import { type Metadata } from "next";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type PublicPageSlug, SECTION_DEFAULTS } from "@repo/contracts/cms/pages";

import { localizedText } from "@app/lib/site/localized-text";

import { SEO_CONFIG } from "./seo";
import { sitePageUrl } from "./site-page-url";

export type PageSeo = Readonly<{
  title?: string | undefined;
  description?: string | undefined;
}> | null;

export type SitePageMetadataInput = {
  slug: PublicPageSlug;
  locale: LocaleCode;
  seo: PageSeo;
};

export const sitePageMetadata = ({ slug, locale, seo }: SitePageMetadataInput): Metadata => {
  const defaults = SECTION_DEFAULTS[`${slug}:seo`];
  const title = localizedText(seo?.title, locale, defaults.title).text;
  const description = localizedText(seo?.description, locale, defaults.description).text;

  return {
    title,
    description,
    openGraph: {
      type: "website",
      siteName: SEO_CONFIG.siteName,
      title,
      description,
      url: sitePageUrl(slug, locale),
      images: [SEO_CONFIG.defaultOgImage],
    },
  };
};
