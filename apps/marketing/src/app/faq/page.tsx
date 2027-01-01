import { type Metadata } from "next";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";

import { serverApi } from "@app/lib/api/server";
import { PAGE_SEO, SEO_CONFIG } from "@app/lib/seo";
import { FaqPageContent } from "@app/modules/faq";

export const metadata: Metadata = {
  title: PAGE_SEO.faq.title,
  description: PAGE_SEO.faq.description,
  keywords: PAGE_SEO.faq.keywords,
  openGraph: {
    title: PAGE_SEO.faq.title,
    description: PAGE_SEO.faq.description,
    url: `${SEO_CONFIG.siteUrl}/faq`,
  },
};

export const revalidate = 300;

const FaqPage = async () => {
  const data = await serverApi.pages.getFaq(DEFAULT_LOCALE_CODE);

  return <FaqPageContent data={data} locale={DEFAULT_LOCALE_CODE} />;
};

export default FaqPage;
