import { RATE_LIMIT_TIER, withPublicRoute, withRateLimit } from "@repo/api-routes";

export const maxDuration = 300;

const handler = async (): Promise<Response> => {
  throw new Error("POST /api/billing/monobank/webhook is not implemented");
};

export const POST = withPublicRoute(withRateLimit(handler, RATE_LIMIT_TIER.SIGNED_WEBHOOK));
