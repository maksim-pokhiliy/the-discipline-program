import { PageSlug } from "@repo/contracts/cms/pages";

import { serverApi } from "@app/lib/api/server";
import { defineSitePage } from "@app/lib/routes";

import { FaqPageContent } from ".";

export const faqPage = defineSitePage({
  slug: PageSlug.FAQ,
  read: serverApi.pages.getFaq,
  Content: FaqPageContent,
});
