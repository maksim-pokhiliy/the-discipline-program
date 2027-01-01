import { type LocaleCode } from "@repo/contracts/cms/locale";

import { type SiteData } from "@app/lib/site";

export const readSite = async (_locale: LocaleCode): Promise<SiteData> => {
  throw new Error("readSite is not implemented");
};
