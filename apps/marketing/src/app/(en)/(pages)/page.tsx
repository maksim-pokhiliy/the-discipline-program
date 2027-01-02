import { englishRoute } from "@app/lib/routes";
import { homePage } from "@app/modules/home/page";

const route = englishRoute(homePage);

export const generateMetadata = route.generateMetadata;

export default route.Page;
