import { NextResponse } from "next/server";

import { isBearerAuthorized, withPublicRoute } from "@repo/api-routes";
import { billingRunApi } from "@repo/api-server/billing";
import { baseEnv } from "@repo/env/base";
import { UnauthorizedError } from "@repo/errors";

export const maxDuration = 300;

const handler = async (request: Request): Promise<Response> => {
  if (!isBearerAuthorized(request.headers.get("authorization"), baseEnv.CRON_SECRET)) {
    throw new UnauthorizedError("Invalid cron secret");
  }

  return NextResponse.json(await billingRunApi.run());
};

export const GET = withPublicRoute(handler);
