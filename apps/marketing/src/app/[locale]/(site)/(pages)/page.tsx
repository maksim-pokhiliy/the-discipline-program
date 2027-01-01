import { localizedRoute } from "@app/lib/routes";
import { homePage } from "@app/modules/home/page";

const route = localizedRoute(homePage);

export const generateMetadata = route.generateMetadata;

export default route.Page;
