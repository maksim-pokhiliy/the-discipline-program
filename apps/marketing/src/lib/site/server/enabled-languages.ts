import { cache } from "react";

import { cmsLocalePublicApi } from "@repo/api-server/cms";
import { type PublicLocale } from "@repo/contracts/cms/locale";

export const readEnabledLanguages = cache(
  (): Promise<PublicLocale[]> => cmsLocalePublicApi.getEnabledLocales(),
);
