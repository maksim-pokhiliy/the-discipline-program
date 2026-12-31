import { NextResponse } from "next/server";

import {
  parseJsonBody,
  parseRequest,
  parseResponse,
  RATE_LIMIT_TIER,
  withPublicRoute,
  withRateLimit,
} from "@repo/api-routes";
import { billingEmailApi, billingOrderApi } from "@repo/api-server/billing";
import {
  fixOrderEmailRequestSchema,
  fixOrderEmailResponseSchema,
} from "@repo/contracts/billing/purchase";

import { afterAnswer } from "@app/lib/server/after-answer";
import { fromSite, sitePreflight } from "@app/lib/server/site-origin";

const fixEmail = async (request: Request): Promise<Response> => {
  const repair = parseRequest(fixOrderEmailRequestSchema, await parseJsonBody(request));

  afterAnswer(() => billingEmailApi.sendSoon());

  const answer = await billingOrderApi.fixEmail(repair);

  return NextResponse.json(parseResponse(fixOrderEmailResponseSchema, answer));
};

export const POST = fromSite(
  withPublicRoute(withRateLimit(fixEmail, RATE_LIMIT_TIER.ORDER, "order-email:")),
);

export const OPTIONS = sitePreflight;
