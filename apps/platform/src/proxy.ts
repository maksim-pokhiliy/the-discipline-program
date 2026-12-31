import { type NextRequest, NextResponse } from "next/server";

import { applyCspHeaders, createCspResponse, getMonitoring } from "@repo/api-routes";
import { AUTH_ROUTES, getToken, hasSessionCookie, isPublicRoute } from "@repo/auth";
import { ROLE_HOMES, UserRole } from "@repo/contracts/iam/auth";
import { logger } from "@repo/shared";

import { LANGUAGE_PARAM, languageOfAddress, rememberLanguage } from "./lib/language-choice";

const PLATFORM_ROLE_HOMES: Record<string, string> = {
  [UserRole.ATHLETE]: ROLE_HOMES[UserRole.ATHLETE],
  [UserRole.COACH]: ROLE_HOMES[UserRole.COACH],
  [UserRole.HEAD_COACH]: ROLE_HOMES[UserRole.HEAD_COACH],
};

const getRoleHome = (role?: string | null): string | null =>
  role ? (PLATFORM_ROLE_HOMES[role] ?? null) : null;

const readToken = async (req: NextRequest) => {
  try {
    return await getToken({ req });
  } catch (error) {
    logger.error("Proxy auth failed", {
      path: req.nextUrl.pathname,
      error: error instanceof Error ? error.message : String(error),
    });
    getMonitoring()?.captureException(error, {
      tags: { component: "proxy-auth", app: "platform" },
      level: "warning",
    });

    return null;
  }
};

const leadHome = (req: NextRequest, home: string): NextResponse =>
  applyCspHeaders(req, NextResponse.redirect(new URL(home, req.url)));

const leadToSignIn = (req: NextRequest, callbackPath?: string): NextResponse => {
  const loginUrl = new URL(AUTH_ROUTES.LOGIN, req.url);
  const language = languageOfAddress(req);

  if (callbackPath !== undefined) {
    loginUrl.searchParams.set("callbackUrl", callbackPath);
  }

  if (language !== null) {
    loginUrl.searchParams.set(LANGUAGE_PARAM, language);
  }

  return rememberLanguage(req, applyCspHeaders(req, NextResponse.redirect(loginUrl)));
};

const letThrough = (req: NextRequest): NextResponse => {
  const response = createCspResponse(req);

  return isPublicRoute(req.nextUrl.pathname) ? rememberLanguage(req, response) : response;
};

export const proxy = async (req: NextRequest) => {
  const path = req.nextUrl.pathname;
  const publicPath = isPublicRoute(path);
  const token = hasSessionCookie(req) ? await readToken(req) : null;

  if (!token) {
    return publicPath ? letThrough(req) : leadToSignIn(req, path);
  }

  const home = getRoleHome(token.role);

  if (home && (path === AUTH_ROUTES.LOGIN || path === "/")) {
    return leadHome(req, home);
  }

  if (publicPath) {
    return letThrough(req);
  }

  if (!home) {
    return leadToSignIn(req);
  }

  return path.startsWith(home) ? letThrough(req) : leadHome(req, home);
};

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon|apple-icon|public|icons|api).*)"],
};
