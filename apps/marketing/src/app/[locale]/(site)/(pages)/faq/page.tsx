import { localizedRoute } from "@app/lib/routes";
import { faqPage } from "@app/modules/faq/page";

const route = localizedRoute(faqPage);

export const generateMetadata = route.generateMetadata;

export default route.Page;
