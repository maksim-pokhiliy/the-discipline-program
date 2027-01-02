import { PageSlug } from "@repo/contracts/cms/pages";

import { serverApi } from "@app/lib/api/server";
import { defineSitePage } from "@app/lib/routes";

import { StorefrontProgramsPageContent } from ".";

export const storefrontPage = defineSitePage({
  slug: PageSlug.STOREFRONT,
  read: serverApi.pages.getStorefrontPrograms,
  Content: StorefrontProgramsPageContent,
});
