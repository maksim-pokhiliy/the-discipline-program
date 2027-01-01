import { localizedRoute } from "@app/lib/routes";
import { storefrontPage } from "@app/modules/storefront/page";

const route = localizedRoute(storefrontPage);

export const generateMetadata = route.generateMetadata;

export default route.Page;
