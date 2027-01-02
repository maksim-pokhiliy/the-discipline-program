import { createCrossOrigin, type CrossOrigin, type RouteHandler } from "@repo/api-routes";
import { PAGE_SLUG_PATH_MAP, PageSlug } from "@repo/contracts/cms/pages";
import { baseEnv } from "@repo/env/base";

const siteUrl = (path: string): URL => new URL(path, baseEnv.NEXT_PUBLIC_MARKETING_URL);

const openToSite = (): CrossOrigin => createCrossOrigin({ origin: siteUrl("/").origin });

export const paymentsDownUrl = (): URL =>
  siteUrl(`${PAGE_SLUG_PATH_MAP[PageSlug.STOREFRONT]}?purchase=PAYMENTS_DOWN`);

export const fromSite =
  (handler: RouteHandler): RouteHandler =>
  (request, context) =>
    openToSite().guard(handler)(request, context);

export const sitePreflight: RouteHandler = (request, context) =>
  openToSite().preflight(request, context);
