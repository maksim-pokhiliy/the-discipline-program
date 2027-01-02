import { cache } from "react";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type SitePageData } from "@repo/contracts/cms/pages";
import { logger } from "@repo/shared";

import { resolveSiteChrome, type SiteData } from "@app/lib/site";

import { errorText } from "./error-text";
import { readLanguageCatalog } from "./language-catalog";
import { readPagesApi } from "./pages-api";
import { withinReadLimit } from "./read-limit";

const causesOf = (results: readonly PromiseSettledResult<unknown>[]): string[] =>
  results.flatMap((result) => (result.status === "rejected" ? [errorText(result.reason)] : []));

const readSitePage = async (locale: LocaleCode): Promise<SitePageData> => {
  const pagesApi = await readPagesApi(locale);

  return withinReadLimit(pagesApi.getSitePage(locale));
};

export const readSite = cache(async (locale: LocaleCode): Promise<SiteData> => {
  const results = await Promise.allSettled([readSitePage(locale), readLanguageCatalog()]);
  const [page, catalog] = results;
  const causes = causesOf(results);

  if (causes.length > 0) {
    logger.error("marketing.site.chrome_unavailable", { locale, causes });
  }

  return {
    locale,
    languages: catalog.status === "fulfilled" ? catalog.value.languages : [],
    chrome: resolveSiteChrome(page.status === "fulfilled" ? page.value : null),
  };
});
