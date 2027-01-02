import { NextResponse } from "next/server";

import {
  type CredentialsRateLimitConfig,
  parseJsonBody,
  parseRequest,
  parseResponse,
  RATE_LIMIT_TIER,
  withCredentialsRateLimit,
  withPublicRoute,
} from "@repo/api-routes";
import { billingEmailApi, billingOrderApi } from "@repo/api-server/billing";
import {
  startOrderRequestSchema,
  startOrderResponseSchema,
} from "@repo/contracts/billing/purchase";

import { afterAnswer } from "@app/lib/server/after-answer";
import { fromSite, sitePreflight } from "@app/lib/server/site-origin";

export const maxDuration = 300;

const START_LIMIT: CredentialsRateLimitConfig = {
  ipTier: RATE_LIMIT_TIER.ORDER,
  callerKeyPrefix: "order-start:",
  identifierTier: RATE_LIMIT_TIER.AUTH,
  identifierFields: ["email"],
  identifierParse: "json",
  identifierKeyPrefix: "order-start-email:",
};

const startOrder = async (request: Request): Promise<Response> => {
  const order = parseRequest(startOrderRequestSchema, await parseJsonBody(request));

  afterAnswer(() => billingEmailApi.sendSoon());

  const answer = await billingOrderApi.start(order);

  return NextResponse.json(parseResponse(startOrderResponseSchema, answer));
};

export const POST = fromSite(withPublicRoute(withCredentialsRateLimit(startOrder, START_LIMIT)));

export const OPTIONS = sitePreflight;
