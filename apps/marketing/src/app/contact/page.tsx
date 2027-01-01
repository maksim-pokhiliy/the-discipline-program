import { type Metadata } from "next";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";

import { serverApi } from "@app/lib/api/server";
import { PAGE_SEO, SEO_CONFIG } from "@app/lib/seo";
import { ContactPageContent } from "@app/modules/contact";

export const metadata: Metadata = {
  title: PAGE_SEO.contact.title,
  description: PAGE_SEO.contact.description,
  keywords: PAGE_SEO.contact.keywords,
  openGraph: {
    title: PAGE_SEO.contact.title,
    description: PAGE_SEO.contact.description,
    url: `${SEO_CONFIG.siteUrl}/contact`,
  },
};

export const revalidate = 300;

const ContactPage = async () => {
  const data = await serverApi.pages.getContact(DEFAULT_LOCALE_CODE);

  return <ContactPageContent data={data} locale={DEFAULT_LOCALE_CODE} />;
};

export default ContactPage;
