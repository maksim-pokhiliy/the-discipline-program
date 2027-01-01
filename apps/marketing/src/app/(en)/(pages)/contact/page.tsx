import { englishRoute } from "@app/lib/routes";
import { contactPage } from "@app/modules/contact/page";

const route = englishRoute(contactPage);

export const generateMetadata = route.generateMetadata;

export default route.Page;
