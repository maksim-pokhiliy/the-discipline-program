import { PageSlug } from "@repo/contracts/cms/pages";

import { serverApi } from "@app/lib/api/server";
import { defineSitePage } from "@app/lib/routes";

import { ContactPageContent } from ".";

export const contactPage = defineSitePage({
  slug: PageSlug.CONTACT,
  read: serverApi.pages.getContact,
  Content: ContactPageContent,
});
