import { type ApiClient } from "@repo/api-client";
import { type LocaleCode } from "@repo/contracts/cms/locale";
import {
  type AboutPageData,
  type BlogPageData,
  type ContactPageData,
  type FaqPageData,
  type HomePageData,
  PageSlug,
  type PublicPageSlug,
  type StorefrontProgramsPageData,
} from "@repo/contracts/cms/pages";

const pageUrl = (slug: PublicPageSlug, locale: LocaleCode): string =>
  `/api/public/pages/${slug}?${new URLSearchParams({ locale })}`;

export const createPagesAPI = (client: ApiClient) => ({
  getHome: (locale: LocaleCode): Promise<HomePageData> =>
    client.request(pageUrl(PageSlug.HOME, locale)),
  getStorefrontPrograms: (locale: LocaleCode): Promise<StorefrontProgramsPageData> =>
    client.request(pageUrl(PageSlug.STOREFRONT, locale)),
  getAbout: (locale: LocaleCode): Promise<AboutPageData> =>
    client.request(pageUrl(PageSlug.ABOUT, locale)),
  getBlog: (): Promise<BlogPageData> => client.request("/api/public/pages/blog"),
  getContact: (locale: LocaleCode): Promise<ContactPageData> =>
    client.request(pageUrl(PageSlug.CONTACT, locale)),
  getFaq: (locale: LocaleCode): Promise<FaqPageData> =>
    client.request(pageUrl(PageSlug.FAQ, locale)),
});
