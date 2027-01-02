import { englishRoute } from "@app/lib/routes";
import { faqPage } from "@app/modules/faq/page";

const route = englishRoute(faqPage);

export const generateMetadata = route.generateMetadata;

export default route.Page;
