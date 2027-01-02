import { type LocaleCode } from "@repo/contracts/cms/locale";
import {
  type AdminPageDetails,
  type AdminPageListItem,
  type UpdatePageSectionData,
} from "@repo/contracts/cms/pages";

export type CmsPagesAdminApi = {
  getPages(locale?: LocaleCode): Promise<AdminPageListItem[]>;
  getPageBySlug(slug: string, locale?: LocaleCode): Promise<AdminPageDetails>;
  updateSection(payload: UpdatePageSectionData): Promise<void>;
};
