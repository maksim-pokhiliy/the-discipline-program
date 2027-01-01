import { type ComponentType } from "react";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type PublicPageSlug } from "@repo/contracts/cms/pages";

import { type PageSeo } from "@app/lib/seo";

export type SitePage = Readonly<{ slug: PublicPageSlug }>;

export type SitePageDefinition<TData extends { seo: PageSeo }> = {
  slug: PublicPageSlug;
  read: (locale: LocaleCode) => Promise<TData>;
  Content: ComponentType<{ data: TData; locale: LocaleCode }>;
};

export const defineSitePage = <TData extends { seo: PageSeo }>(
  _definition: SitePageDefinition<TData>,
): SitePage => {
  throw new Error("defineSitePage is not implemented");
};
