import { englishRoute } from "@app/lib/routes";
import { storefrontPage } from "@app/modules/storefront/page";

const route = englishRoute(storefrontPage);

export const generateMetadata = route.generateMetadata;

export default route.Page;
