import { type Metadata } from "next";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";

import { serverApi } from "@app/lib/api/server";
import { PAGE_SEO, SEO_CONFIG } from "@app/lib/seo";
import { StorefrontProgramsPageContent } from "@app/modules/storefront";

export const metadata: Metadata = {
  title: PAGE_SEO.storefront.title,
  description: PAGE_SEO.storefront.description,
  keywords: PAGE_SEO.storefront.keywords,
  openGraph: {
    title: PAGE_SEO.storefront.title,
    description: PAGE_SEO.storefront.description,
    url: `${SEO_CONFIG.siteUrl}/storefront`,
  },
};

export const revalidate = 300;

const StorefrontProgramsPage = async () => {
  const data = await serverApi.pages.getStorefrontPrograms(DEFAULT_LOCALE_CODE);

  return <StorefrontProgramsPageContent data={data} locale={DEFAULT_LOCALE_CODE} />;
};

export default StorefrontProgramsPage;
