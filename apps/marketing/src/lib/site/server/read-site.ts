import { cache } from "react";

import { cmsPagesPublicApi } from "@repo/api-server/cms";
import { type LocaleCode } from "@repo/contracts/cms/locale";
import { logger } from "@repo/shared";

import { resolveSiteChrome, type SiteData } from "@app/lib/site";

import { readEnabledLanguages } from "./enabled-languages";
import { withinReadLimit } from "./read-limit";

const causesOf = (results: readonly PromiseSettledResult<unknown>[]): string[] =>
  results.flatMap((result) =>
    result.status === "rejected"
      ? [result.reason instanceof Error ? result.reason.message : String(result.reason)]
      : [],
  );

export const readSite = cache(async (locale: LocaleCode): Promise<SiteData> => {
  const results = await Promise.allSettled([
    withinReadLimit(cmsPagesPublicApi.getSitePage(locale)),
    readEnabledLanguages(),
  ]);
  const [page, languages] = results;
  const causes = causesOf(results);

  if (causes.length > 0) {
    logger.error("marketing.site.chrome_unavailable", { locale, causes });
  }

  return {
    locale,
    languages: languages.status === "fulfilled" ? languages.value : [],
    chrome: resolveSiteChrome(page.status === "fulfilled" ? page.value : null),
  };
});
