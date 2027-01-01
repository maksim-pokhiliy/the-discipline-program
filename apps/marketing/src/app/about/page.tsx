import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";
import { PageSlug } from "@repo/contracts/cms/pages";

import { serverApi } from "@app/lib/api/server";
import { sitePageMetadata } from "@app/lib/seo";
import { AboutPageContent } from "@app/modules/about";

export const metadata = sitePageMetadata({
  slug: PageSlug.ABOUT,
  locale: DEFAULT_LOCALE_CODE,
  seo: null,
});

export const revalidate = 300;

const AboutPage = async () => {
  const data = await serverApi.pages.getAbout(DEFAULT_LOCALE_CODE);

  return <AboutPageContent data={data} locale={DEFAULT_LOCALE_CODE} />;
};

export default AboutPage;
