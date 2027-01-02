import { NextResponse } from "next/server";

import {
  parseQuery,
  parseRequest,
  withPublicRoute,
  withRateLimit,
  RATE_LIMIT_TIER,
} from "@repo/api-routes";
import type { RouteContext } from "@repo/api-routes";
import { cmsPagesPublicApi } from "@repo/api-server/cms";
import { localeQuerySchema } from "@repo/contracts/cms/locale";
import {
  getPageBySlugParamsSchema,
  getHomePageResponseSchema,
  getStorefrontProgramsPageResponseSchema,
  getAboutPageResponseSchema,
  getBlogPageResponseSchema,
  getContactPageResponseSchema,
  getFaqPageResponseSchema,
  getOfferPageResponseSchema,
  getSitePageResponseSchema,
  PageSlug,
} from "@repo/contracts/cms/pages";

import { type PageHandler, pageHandler } from "./page-handler";

const PAGE_HANDLERS: Record<PageSlug, PageHandler> = {
  [PageSlug.HOME]: pageHandler(getHomePageResponseSchema, cmsPagesPublicApi.getHomePage),
  [PageSlug.STOREFRONT]: pageHandler(
    getStorefrontProgramsPageResponseSchema,
    cmsPagesPublicApi.getStorefrontProgramsPage,
  ),
  [PageSlug.ABOUT]: pageHandler(getAboutPageResponseSchema, cmsPagesPublicApi.getAboutPage),
  [PageSlug.BLOG]: pageHandler(getBlogPageResponseSchema, cmsPagesPublicApi.getBlogPage),
  [PageSlug.CONTACT]: pageHandler(getContactPageResponseSchema, cmsPagesPublicApi.getContactPage),
  [PageSlug.FAQ]: pageHandler(getFaqPageResponseSchema, cmsPagesPublicApi.getFaqPage),
  [PageSlug.OFFER]: pageHandler(getOfferPageResponseSchema, cmsPagesPublicApi.getOfferPage),
  [PageSlug.SITE]: pageHandler(getSitePageResponseSchema, cmsPagesPublicApi.getSitePage),
};

const handler = async (request: Request, context: RouteContext): Promise<Response> => {
  const { pageSlug } = parseRequest(getPageBySlugParamsSchema, await context.params);
  const { locale } = parseQuery(localeQuerySchema, request);

  return NextResponse.json(await PAGE_HANDLERS[pageSlug](locale));
};

export const GET = withPublicRoute(withRateLimit(handler, RATE_LIMIT_TIER.PUBLIC));
