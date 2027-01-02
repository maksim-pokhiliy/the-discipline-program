import { NextResponse } from "next/server";

import {
  parseQuery,
  parseRequest,
  withPublicRoute,
  withRateLimit,
  RATE_LIMIT_TIER,
} from "@repo/api-routes";
import type { RouteContext } from "@repo/api-routes";
import { type cmsPagesPublicApi } from "@repo/api-server/cms";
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

import { readPagesApi } from "@app/lib/site/server";

import { type PageHandler, pageHandler } from "./page-handler";

const pageHandlersOf = (api: typeof cmsPagesPublicApi): Record<PageSlug, PageHandler> => ({
  [PageSlug.HOME]: pageHandler(getHomePageResponseSchema, api.getHomePage),
  [PageSlug.STOREFRONT]: pageHandler(
    getStorefrontProgramsPageResponseSchema,
    api.getStorefrontProgramsPage,
  ),
  [PageSlug.ABOUT]: pageHandler(getAboutPageResponseSchema, api.getAboutPage),
  [PageSlug.BLOG]: pageHandler(getBlogPageResponseSchema, api.getBlogPage),
  [PageSlug.CONTACT]: pageHandler(getContactPageResponseSchema, api.getContactPage),
  [PageSlug.FAQ]: pageHandler(getFaqPageResponseSchema, api.getFaqPage),
  [PageSlug.OFFER]: pageHandler(getOfferPageResponseSchema, api.getOfferPage),
  [PageSlug.SITE]: pageHandler(getSitePageResponseSchema, api.getSitePage),
});

const handler = async (request: Request, context: RouteContext): Promise<Response> => {
  const { pageSlug } = parseRequest(getPageBySlugParamsSchema, await context.params);
  const { locale } = parseQuery(localeQuerySchema, request);

  const pageHandlers = pageHandlersOf(await readPagesApi(locale));

  return NextResponse.json(await pageHandlers[pageSlug](locale));
};

export const GET = withPublicRoute(withRateLimit(handler, RATE_LIMIT_TIER.PUBLIC));
