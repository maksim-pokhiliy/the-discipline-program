import { PageSlug } from "@repo/contracts/cms/pages";

import { serverApi } from "@app/lib/api/server";
import { defineSitePage } from "@app/lib/routes";

import { BlogPageContent } from ".";

export const blogPage = defineSitePage({
  slug: PageSlug.BLOG,
  read: serverApi.pages.getBlog,
  Content: BlogPageContent,
});
