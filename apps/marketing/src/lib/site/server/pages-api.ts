import { type cmsPagesPublicApi } from "@repo/api-server/cms";
import { type LocaleCode } from "@repo/contracts/cms/locale";

export const readPagesApi = async (_locale: LocaleCode): Promise<typeof cmsPagesPublicApi> => {
  throw new Error("readPagesApi is not implemented");
};
