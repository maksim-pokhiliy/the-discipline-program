import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";
import { PageSlug } from "@repo/contracts/cms/pages";

import { serverApi } from "@app/lib/api/server";
import { sitePageMetadata } from "@app/lib/seo";
import { HomePageContent } from "@app/modules/home";

export const metadata = sitePageMetadata({
  slug: PageSlug.HOME,
  locale: DEFAULT_LOCALE_CODE,
  seo: null,
});

export const revalidate = 300;

const HomePage = async () => {
  const data = await serverApi.pages.getHome(DEFAULT_LOCALE_CODE);

  return <HomePageContent data={data} locale={DEFAULT_LOCALE_CODE} />;
};

export default HomePage;
