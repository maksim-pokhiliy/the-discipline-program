import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

import {
  isBearerAuthorized,
  parseQuery,
  RATE_LIMIT_TIER,
  withPublicRoute,
  withRateLimit,
} from "@repo/api-routes";
import { revalidateQuerySchema } from "@repo/contracts/cms/pages";
import { baseEnv } from "@repo/env/base";
import { UnauthorizedError } from "@repo/errors";

const CALLER_KEY_PREFIX = "revalidate:";

const handler = async (request: Request) => {
  if (!isBearerAuthorized(request.headers.get("authorization"), baseEnv.REVALIDATE_SECRET)) {
    throw new UnauthorizedError("Invalid revalidation token");
  }

  const target = parseQuery(revalidateQuerySchema, request);

  revalidatePath(target.path, target.type);

  return NextResponse.json({ revalidated: true, ...target });
};

export const GET = withPublicRoute(
  withRateLimit(handler, RATE_LIMIT_TIER.PUBLIC, CALLER_KEY_PREFIX),
);
