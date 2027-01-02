import { cache } from "react";

import {
  cmsLocalePreviewApi,
  cmsLocalePublicApi,
  type LocalePreviewCatalog,
} from "@repo/api-server/cms";

import { readPreviewedCode } from "./preview-pass";
import { withinReadLimit } from "./read-limit";

const readPublicCatalog = async (): Promise<LocalePreviewCatalog> => ({
  languages: await cmsLocalePublicApi.getEnabledLocales(),
  previewed: null,
});

export const readLanguageCatalog = cache(async (): Promise<LocalePreviewCatalog> => {
  const code = await readPreviewedCode();

  return withinReadLimit(
    code === null ? readPublicCatalog() : cmsLocalePreviewApi.getCatalog(code),
  );
});
