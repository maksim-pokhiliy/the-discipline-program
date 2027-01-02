import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import { marketingPagePath, PageSlug, type PublicPageSlug } from "@repo/contracts/cms/pages";

import { SEO_CONFIG } from "./seo";

export const sitePageUrl = (slug: PublicPageSlug, locale: LocaleCode): string =>
  slug === PageSlug.HOME && locale === DEFAULT_LOCALE_CODE
    ? SEO_CONFIG.siteUrl
    : `${SEO_CONFIG.siteUrl}${marketingPagePath(slug, locale)}`;
