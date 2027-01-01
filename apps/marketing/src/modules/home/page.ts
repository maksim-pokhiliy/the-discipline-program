import { PageSlug } from "@repo/contracts/cms/pages";

import { serverApi } from "@app/lib/api/server";
import { defineSitePage } from "@app/lib/routes";

import { HomePageContent } from ".";

export const homePage = defineSitePage({
  slug: PageSlug.HOME,
  read: serverApi.pages.getHome,
  Content: HomePageContent,
});
