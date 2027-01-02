import { NextResponse } from "next/server";

import {
  parseRequest,
  parseResponse,
  RATE_LIMIT_TIER,
  type RouteHandler,
  withPublicRoute,
  withRateLimit,
} from "@repo/api-routes";
import { billingEmailApi, billingOrderApi } from "@repo/api-server/billing";
import { sendOrderLetterResponseSchema } from "@repo/contracts/billing/purchase";
import { validateInviteParamsSchema } from "@repo/contracts/iam/invite-token";

import { afterAnswer } from "@app/lib/server/after-answer";

const sendLetter: RouteHandler = async (_request, context) => {
  const { token } = parseRequest(validateInviteParamsSchema, await context.params);

  afterAnswer(() => billingEmailApi.sendSoon());
  await billingOrderApi.sendLetterByLink(token);

  return NextResponse.json(parseResponse(sendOrderLetterResponseSchema, { outcome: "SENT" }));
};

export const POST = withPublicRoute(
  withRateLimit(sendLetter, RATE_LIMIT_TIER.ORDER, "invite-letter:"),
);
