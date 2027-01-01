import { cache, type ComponentType, type ReactElement } from "react";

import { type Metadata } from "next";
import { unstable_rethrow } from "next/navigation";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type PublicPageSlug } from "@repo/contracts/cms/pages";

import { type PageSeo, sitePageMetadata } from "@app/lib/seo";

export type SitePage = Readonly<{
  slug: PublicPageSlug;
  readMetadata: (locale: LocaleCode) => Promise<Metadata>;
  render: (locale: LocaleCode) => Promise<ReactElement>;
}>;

export type SitePageDefinition<TData extends { seo: PageSeo }> = {
  slug: PublicPageSlug;
  read: (locale: LocaleCode) => Promise<TData>;
  Content: ComponentType<{ data: TData; locale: LocaleCode }>;
};

export const defineSitePage = <TData extends { seo: PageSeo }>({
  slug,
  read,
  Content,
}: SitePageDefinition<TData>): SitePage => {
  const readOnce = cache(read);

  const readSeo = async (locale: LocaleCode): Promise<PageSeo> => {
    try {
      return (await readOnce(locale)).seo;
    } catch (error) {
      unstable_rethrow(error);

      return null;
    }
  };

  return {
    slug,
    readMetadata: async (locale) => sitePageMetadata({ slug, locale, seo: await readSeo(locale) }),
    render: async (locale) => <Content data={await readOnce(locale)} locale={locale} />,
  };
};
