import { PageSlug } from "@repo/contracts/cms/pages";

import { serverApi } from "@app/lib/api/server";
import { defineSitePage } from "@app/lib/routes";

import { AboutPageContent } from ".";

export const aboutPage = defineSitePage({
  slug: PageSlug.ABOUT,
  read: serverApi.pages.getAbout,
  Content: AboutPageContent,
});
