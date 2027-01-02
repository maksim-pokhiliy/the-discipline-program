import { cache } from "react";

import { cmsLocalePublicApi } from "@repo/api-server/cms";
import { type PublicLocale } from "@repo/contracts/cms/locale";

import { withinReadLimit } from "./read-limit";

export const readEnabledLanguages = cache(
  (): Promise<PublicLocale[]> => withinReadLimit(cmsLocalePublicApi.getEnabledLocales()),
);
