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
  sendOrderLetterRequestSchema,
  sendOrderLetterResponseSchema,
} from "@repo/contracts/billing/purchase";

import { afterAnswer } from "@app/lib/server/after-answer";
import { fromSite, sitePreflight } from "@app/lib/server/site-origin";

const sendLetter = async (request: Request): Promise<Response> => {
  const { secret } = parseRequest(sendOrderLetterRequestSchema, await parseJsonBody(request));

  afterAnswer(() => billingEmailApi.sendSoon());

  const answer = await billingOrderApi.sendLetter(secret);

  return NextResponse.json(parseResponse(sendOrderLetterResponseSchema, answer));
};

export const POST = fromSite(
  withPublicRoute(withRateLimit(sendLetter, RATE_LIMIT_TIER.ORDER, "order-letter:")),
);

export const OPTIONS = sitePreflight;
