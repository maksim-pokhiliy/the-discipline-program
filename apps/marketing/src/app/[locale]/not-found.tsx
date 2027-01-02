import { type LocalizedRouteProps, readNotFoundMetadata } from "@app/lib/routes";
import { resolvePageLocale } from "@app/lib/site/server";

export const generateMetadata = async ({ params }: LocalizedRouteProps) =>
  readNotFoundMetadata(await resolvePageLocale((await params).locale));

export { SiteNotFound as default } from "@app/lib/components/states";
