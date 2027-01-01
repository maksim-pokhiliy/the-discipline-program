import { type ComponentType, type ReactElement } from "react";

import { type Metadata } from "next";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type PublicPageSlug } from "@repo/contracts/cms/pages";

import { sitePageMetadata } from "@app/lib/seo";
import { readPageSeo } from "@app/lib/site/server";

export type SitePage = Readonly<{
  slug: PublicPageSlug;
  readMetadata: (locale: LocaleCode) => Promise<Metadata>;
  render: (locale: LocaleCode) => Promise<ReactElement>;
}>;

export type SitePageDefinition<TData> = {
  slug: PublicPageSlug;
  read: (locale: LocaleCode) => Promise<TData>;
  Content: ComponentType<{ data: TData; locale: LocaleCode }>;
};

export const defineSitePage = <TData,>({
  slug,
  read,
  Content,
}: SitePageDefinition<TData>): SitePage => ({
  slug,
  readMetadata: async (locale) =>
    sitePageMetadata({ slug, locale, seo: await readPageSeo(slug, locale) }),
  render: async (locale) => <Content data={await read(locale)} locale={locale} />,
});
