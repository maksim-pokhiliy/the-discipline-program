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
  orderStatusRequestSchema,
  orderStatusResponseSchema,
} from "@repo/contracts/billing/purchase";

import { afterAnswer } from "@app/lib/server/after-answer";
import { fromSite, sitePreflight } from "@app/lib/server/site-origin";

export const maxDuration = 300;

const readStatus = async (request: Request): Promise<Response> => {
  const { secret } = parseRequest(orderStatusRequestSchema, await parseJsonBody(request));
  const status = await billingOrderApi.readStatus(secret);

  afterAnswer(async () => {
    await billingOrderApi.askBank(secret);
    await billingEmailApi.sendSoon();
  });

  return NextResponse.json(parseResponse(orderStatusResponseSchema, status));
};

export const POST = fromSite(
  withPublicRoute(withRateLimit(readStatus, RATE_LIMIT_TIER.ORDER_STATUS, "order-status:")),
);

export const OPTIONS = sitePreflight;
