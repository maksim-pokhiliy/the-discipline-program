import { type ApiClient } from "@repo/api-client";
import { type LocaleCode } from "@repo/contracts/cms/locale";
import {
  type AboutPageData,
  type BlogPageData,
  type ContactPageData,
  type FaqPageData,
  type HomePageData,
  type StorefrontProgramsPageData,
} from "@repo/contracts/cms/pages";

export const createPagesAPI = (client: ApiClient) => ({
  getHome: (_locale: LocaleCode): Promise<HomePageData> => client.request("/api/public/pages/home"),

  getStorefrontPrograms: (_locale: LocaleCode): Promise<StorefrontProgramsPageData> =>
    client.request("/api/public/pages/storefront"),

  getAbout: (_locale: LocaleCode): Promise<AboutPageData> =>
    client.request("/api/public/pages/about"),
  getBlog: (): Promise<BlogPageData> => client.request("/api/public/pages/blog"),
  getContact: (_locale: LocaleCode): Promise<ContactPageData> =>
    client.request("/api/public/pages/contact"),
  getFaq: (_locale: LocaleCode): Promise<FaqPageData> => client.request("/api/public/pages/faq"),
});
