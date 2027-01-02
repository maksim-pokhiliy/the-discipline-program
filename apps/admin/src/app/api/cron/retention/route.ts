import { NextResponse } from "next/server";

import { isBearerAuthorized, withPublicRoute } from "@repo/api-routes";
import { runRetentionSweep } from "@repo/api-server/retention";
import { baseEnv } from "@repo/env/base";
import { UnauthorizedError } from "@repo/errors";

const handler = async (request: Request) => {
  if (!isBearerAuthorized(request.headers.get("authorization"), baseEnv.CRON_SECRET)) {
    throw new UnauthorizedError("Invalid cron secret");
  }

  const result = await runRetentionSweep();

  return NextResponse.json(result);
};

export const GET = withPublicRoute(handler);
