import { ForbiddenError } from "@repo/errors";

import { withPublicRoute } from "./route-helpers";
import { type RouteHandler } from "./types";

export type CrossOrigin = {
  guard: (handler: RouteHandler) => RouteHandler;
  preflight: RouteHandler;
};

const NO_CONTENT = 204;
const PREFLIGHT_MAX_AGE_SECONDS = 600;
const READABLE_HEADERS = "Retry-After, X-Request-Id";
const PREFLIGHT_HEADERS = {
  "Access-Control-Allow-Methods": "POST",
  "Access-Control-Allow-Headers": "Content-Type, Idempotency-Key",
  "Access-Control-Max-Age": String(PREFLIGHT_MAX_AGE_SECONDS),
};

const refuse = withPublicRoute(async () => {
  throw new ForbiddenError();
});

const allowPreflight: RouteHandler = async () =>
  new Response(null, { status: NO_CONTENT, headers: PREFLIGHT_HEADERS });

export const createCrossOrigin = ({ origin: site }: { origin: string }): CrossOrigin => {
  const isFromSite = (request: Request): boolean => request.headers.get("origin") === site;

  const withOriginHeaders =
    (handler: RouteHandler): RouteHandler =>
    async (request, context) => {
      const response = await handler(request, context);

      response.headers.append("Vary", "Origin");
      response.headers.set("Cache-Control", "no-store");

      if (isFromSite(request)) {
        response.headers.set("Access-Control-Allow-Origin", site);
        response.headers.set("Access-Control-Expose-Headers", READABLE_HEADERS);
      }

      return response;
    };

  return {
    guard: (handler) =>
      withOriginHeaders((request, context) => {
        const isAdmitted = isFromSite(request) || !request.headers.has("origin");

        return (isAdmitted ? handler : refuse)(request, context);
      }),
    preflight: withOriginHeaders((request, context) =>
      (isFromSite(request) ? allowPreflight : refuse)(request, context),
    ),
  };
};
