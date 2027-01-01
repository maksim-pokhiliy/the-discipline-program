import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";
import { PageSlug } from "@repo/contracts/cms/pages";

import { serverApi } from "@app/lib/api/server";
import { sitePageMetadata } from "@app/lib/seo";
import { BlogPageContent } from "@app/modules/blog";

export const metadata = sitePageMetadata({
  slug: PageSlug.BLOG,
  locale: DEFAULT_LOCALE_CODE,
  seo: null,
});

export const dynamic = "force-dynamic";

const BlogPage = async () => {
  const data = await serverApi.pages.getBlog();

  return <BlogPageContent data={data} />;
};

export default BlogPage;
