import { NextResponse } from "next/server";

import { RATE_LIMIT_TIER, withPublicRoute, withRateLimit } from "@repo/api-routes";
import { billingEmailApi, billingWebhookApi } from "@repo/api-server/billing";

import { afterAnswer } from "@app/lib/server/after-answer";

const SIGNATURE_HEADER = "x-sign";

export const maxDuration = 300;

const handler = async (request: Request): Promise<Response> => {
  afterAnswer(() => billingEmailApi.sendSoon());

  const rawBody = await request.text();
  const signature = request.headers.get(SIGNATURE_HEADER) ?? "";

  await billingWebhookApi.receive({ rawBody, signature });

  return NextResponse.json({ received: true });
};

export const POST = withPublicRoute(withRateLimit(handler, RATE_LIMIT_TIER.SIGNED_WEBHOOK));
