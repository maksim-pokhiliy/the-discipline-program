import {
  type AuthenticatedHandler,
  parseRequest,
  RATE_LIMIT_TIER,
  type RouteHandler,
  signValue,
  withAuthRateLimit,
} from "@repo/api-routes";
import { cmsLocalePreviewApi } from "@repo/api-server/cms";
import { AUTH_ROUTES } from "@repo/auth";
import {
  DEFAULT_LOCALE_CODE,
  LOCALE_PREVIEW_ENTRY_PURPOSE,
  LOCALE_PREVIEW_PROBLEM_PARAM,
  localeCodeParamsSchema,
  type LocalePreviewProblem,
  localePreviewEntryPath,
} from "@repo/contracts/cms/locale";
import { marketingPagePath, PageSlug } from "@repo/contracts/cms/pages";
import { baseEnv } from "@repo/env/base";
import { logger } from "@repo/shared";

import { withAdminAuth } from "@app/lib/server/auth";

const LANGUAGES_PATH = "/languages";
const SEE_OTHER = 303;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const TICKET_LIFETIME_MS = 60_000;
const LOGIN_PATH = `${AUTH_ROUTES.LOGIN}?${new URLSearchParams({ callbackUrl: "/" })}`;

const leadTo = (location: string): Response =>
  new Response(null, {
    status: SEE_OTHER,
    headers: { "Cache-Control": "no-store", Location: location },
  });

const leadToSite = (path: string): Response =>
  leadTo(`${baseEnv.NEXT_PUBLIC_MARKETING_URL}${path}`);

const leadToLanguages = (problem: LocalePreviewProblem): Response =>
  leadTo(`${LANGUAGES_PATH}?${new URLSearchParams({ [LOCALE_PREVIEW_PROBLEM_PARAM]: problem })}`);

const openPreview: AuthenticatedHandler = async (_request, context) => {
  const { code } = parseRequest(localeCodeParamsSchema, await context.params);
  const publicPath = marketingPagePath(PageSlug.HOME, code);

  if (code === DEFAULT_LOCALE_CODE) {
    return leadToSite(publicPath);
  }

  const { languages, previewed } = await cmsLocalePreviewApi.getCatalog(code);

  if (!languages.some((language) => language.code === code)) {
    return leadToLanguages("gone");
  }

  if (previewed === null) {
    return leadToSite(publicPath);
  }

  const secret = baseEnv.REVALIDATE_SECRET;

  if (!secret) {
    logger.warn("admin.locale_preview.not_set_up");

    return leadToLanguages("not-set-up");
  }

  const ticket = signValue({
    value: code,
    purpose: LOCALE_PREVIEW_ENTRY_PURPOSE,
    secret,
    expiresAt: new Date(Date.now() + TICKET_LIFETIME_MS),
  });

  return leadToSite(localePreviewEntryPath(ticket));
};

const openForAdmin = withAdminAuth(withAuthRateLimit(openPreview, RATE_LIMIT_TIER.API));

export const GET: RouteHandler = async (request, context) => {
  const answer = await openForAdmin(request, context);

  if (answer.status === SEE_OTHER) {
    return answer;
  }

  return answer.status === UNAUTHORIZED || answer.status === FORBIDDEN
    ? leadTo(LOGIN_PATH)
    : leadToLanguages("failed");
};
