import { englishRoute } from "@app/lib/routes";
import { blogPage } from "@app/modules/blog/page";

const route = englishRoute(blogPage);

export const generateMetadata = route.generateMetadata;

export default route.Page;
