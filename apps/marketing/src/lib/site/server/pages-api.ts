import { cmsPagesPreviewApi, cmsPagesPublicApi } from "@repo/api-server/cms";
import { type LocaleCode } from "@repo/contracts/cms/locale";

import { readPreviewedCode } from "./preview-pass";

export const readPagesApi = async (locale: LocaleCode): Promise<typeof cmsPagesPublicApi> =>
  (await readPreviewedCode()) === locale ? cmsPagesPreviewApi : cmsPagesPublicApi;
