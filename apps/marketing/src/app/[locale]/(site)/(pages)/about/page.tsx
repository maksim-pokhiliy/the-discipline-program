import { localizedRoute } from "@app/lib/routes";
import { aboutPage } from "@app/modules/about/page";

const route = localizedRoute(aboutPage);

export const generateMetadata = route.generateMetadata;

export default route.Page;
