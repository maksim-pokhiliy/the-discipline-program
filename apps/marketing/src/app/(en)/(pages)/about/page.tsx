import { englishRoute } from "@app/lib/routes";
import { aboutPage } from "@app/modules/about/page";

const route = englishRoute(aboutPage);

export const generateMetadata = route.generateMetadata;

export default route.Page;
