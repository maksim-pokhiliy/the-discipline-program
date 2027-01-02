import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";

import { readNotFoundMetadata } from "@app/lib/routes";

export const generateMetadata = () => readNotFoundMetadata(DEFAULT_LOCALE_CODE);

export { SiteNotFound as default } from "@app/lib/components/states";
