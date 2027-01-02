import { type RouteHandler, seeOther } from "@repo/api-routes";

import { endPreview } from "@app/lib/site/server";

const HOME_PATH = "/";
const SAME_ORIGIN = "same-origin";
const OWN_ORIGIN = "https://site.invalid";
const OWN_PATH = /^\/(?!\/)/;

const isFromSite = ({ headers }: Request): boolean =>
  (headers.get("sec-fetch-site") ?? SAME_ORIGIN) === SAME_ORIGIN;

const ownPathOf = (address: string): string => {
  if (!URL.canParse(address, OWN_ORIGIN)) {
    return HOME_PATH;
  }

  const { origin, pathname, search } = new URL(address, OWN_ORIGIN);

  return origin === OWN_ORIGIN && OWN_PATH.test(pathname) ? `${pathname}${search}` : HOME_PATH;
};

export const POST: RouteHandler = async (request) => {
  if (!isFromSite(request)) {
    return seeOther(HOME_PATH);
  }

  const response = seeOther(ownPathOf(new URL(request.url).searchParams.get("to") ?? HOME_PATH));

  endPreview(response, request);

  return response;
};
