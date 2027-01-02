import { NextResponse } from "next/server";

import { type RouteHandler } from "@repo/api-routes";

import { endPreview } from "@app/lib/site/server";

const SEE_OTHER = 303;
const HOME_PATH = "/";
const SAME_ORIGIN = "same-origin";
const OWN_ORIGIN = "https://site.invalid";

const isFromSite = ({ headers }: Request): boolean =>
  (headers.get("sec-fetch-site") ?? SAME_ORIGIN) === SAME_ORIGIN;

const ownPathOf = (address: string): string => {
  if (!URL.canParse(address, OWN_ORIGIN)) {
    return HOME_PATH;
  }

  const { origin, pathname, search } = new URL(address, OWN_ORIGIN);

  return origin === OWN_ORIGIN && !pathname.startsWith("//") ? `${pathname}${search}` : HOME_PATH;
};

const leadTo = (path: string): NextResponse =>
  new NextResponse(null, {
    status: SEE_OTHER,
    headers: { "Cache-Control": "no-store", Location: path },
  });

export const POST: RouteHandler = async (request) => {
  if (!isFromSite(request)) {
    return leadTo(HOME_PATH);
  }

  const response = leadTo(ownPathOf(new URL(request.url).searchParams.get("to") ?? HOME_PATH));

  endPreview(response, request);

  return response;
};
