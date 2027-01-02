import { localizedRoute } from "@app/lib/routes";
import { contactPage } from "@app/modules/contact/page";

const route = localizedRoute(contactPage);

export const generateMetadata = route.generateMetadata;

export default route.Page;
