import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";
import { PageSlug } from "@repo/contracts/cms/pages";

import { serverApi } from "@app/lib/api/server";
import { sitePageMetadata } from "@app/lib/seo";
import { StorefrontProgramsPageContent } from "@app/modules/storefront";

export const metadata = sitePageMetadata({
  slug: PageSlug.STOREFRONT,
  locale: DEFAULT_LOCALE_CODE,
  seo: null,
});

export const revalidate = 300;

const StorefrontProgramsPage = async () => {
  const data = await serverApi.pages.getStorefrontPrograms(DEFAULT_LOCALE_CODE);

  return <StorefrontProgramsPageContent data={data} locale={DEFAULT_LOCALE_CODE} />;
};

export default StorefrontProgramsPage;
