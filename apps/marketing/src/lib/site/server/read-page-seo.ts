import { cmsPagesPublicApi } from "@repo/api-server/cms";
import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type PublicPageSlug } from "@repo/contracts/cms/pages";
import { logger } from "@repo/shared";

import { type PageSeo } from "@app/lib/seo";

import { withinReadLimit } from "./read-limit";

export const readPageSeo = async (slug: PublicPageSlug, locale: LocaleCode): Promise<PageSeo> => {
  try {
    return await withinReadLimit(cmsPagesPublicApi.getPageSeo(slug, locale));
  } catch (error) {
    logger.warn("marketing.page.seo_unavailable", {
      slug,
      locale,
      error: error instanceof Error ? error.message : String(error),
    });

    return null;
  }
};
