import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type PublicPageSlug } from "@repo/contracts/cms/pages";
import { logger } from "@repo/shared";

import { type PageSeo } from "@app/lib/seo";

import { errorText } from "./error-text";
import { readPagesApi } from "./pages-api";
import { withinReadLimit } from "./read-limit";

export const readPageSeo = async (slug: PublicPageSlug, locale: LocaleCode): Promise<PageSeo> => {
  try {
    const pagesApi = await readPagesApi(locale);

    return await withinReadLimit(pagesApi.getPageSeo(slug, locale));
  } catch (error) {
    logger.warn("marketing.page.seo_unavailable", { slug, locale, error: errorText(error) });

    return null;
  }
};
