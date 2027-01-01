import { type Metadata } from "next";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";

import { serverApi } from "@app/lib/api/server";
import { PAGE_SEO, SEO_CONFIG } from "@app/lib/seo";
import { AboutPageContent } from "@app/modules/about";

export const metadata: Metadata = {
  title: PAGE_SEO.about.title,
  description: PAGE_SEO.about.description,
  keywords: PAGE_SEO.about.keywords,
  openGraph: {
    title: PAGE_SEO.about.title,
    description: PAGE_SEO.about.description,
    url: `${SEO_CONFIG.siteUrl}/about`,
  },
};

export const revalidate = 300;

const AboutPage = async () => {
  const data = await serverApi.pages.getAbout(DEFAULT_LOCALE_CODE);

  return <AboutPageContent data={data} locale={DEFAULT_LOCALE_CODE} />;
};

export default AboutPage;
