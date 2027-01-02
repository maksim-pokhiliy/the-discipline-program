import { type NextRequest, type NextResponse } from "next/server";

import { isPageLanguage } from "./words";

export const LANGUAGE_PARAM = "lang";
export const LANGUAGE_COOKIE = "tdp-lang";

const YEAR_SECONDS = 365 * 24 * 60 * 60;

const isPageLoad = ({ headers }: NextRequest): boolean =>
  (headers.get("sec-fetch-dest") ?? "document") === "document" &&
  !headers.get("sec-purpose")?.includes("prefetch");

export const languageOfAddress = ({ nextUrl }: NextRequest): string | null => {
  const code = nextUrl.searchParams.get(LANGUAGE_PARAM);

  return isPageLanguage(code) ? code : null;
};

export const rememberLanguage = (req: NextRequest, response: NextResponse): NextResponse => {
  const code = languageOfAddress(req);

  if (code !== null && isPageLoad(req)) {
    response.cookies.set(LANGUAGE_COOKIE, code, {
      path: "/",
      maxAge: YEAR_SECONDS,
      sameSite: "lax",
      httpOnly: true,
      secure: req.nextUrl.protocol === "https:",
    });
  }

  return response;
};
