import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";
import { PageSlug } from "@repo/contracts/cms/pages";

import { serverApi } from "@app/lib/api/server";
import { sitePageMetadata } from "@app/lib/seo";
import { ContactPageContent } from "@app/modules/contact";

export const metadata = sitePageMetadata({
  slug: PageSlug.CONTACT,
  locale: DEFAULT_LOCALE_CODE,
  seo: null,
});

export const revalidate = 300;

const ContactPage = async () => {
  const data = await serverApi.pages.getContact(DEFAULT_LOCALE_CODE);

  return <ContactPageContent data={data} locale={DEFAULT_LOCALE_CODE} />;
};

export default ContactPage;
