import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";
import { PageSlug } from "@repo/contracts/cms/pages";

import { serverApi } from "@app/lib/api/server";
import { sitePageMetadata } from "@app/lib/seo";
import { FaqPageContent } from "@app/modules/faq";

export const metadata = sitePageMetadata({
  slug: PageSlug.FAQ,
  locale: DEFAULT_LOCALE_CODE,
  seo: null,
});

export const revalidate = 300;

const FaqPage = async () => {
  const data = await serverApi.pages.getFaq(DEFAULT_LOCALE_CODE);

  return <FaqPageContent data={data} locale={DEFAULT_LOCALE_CODE} />;
};

export default FaqPage;
