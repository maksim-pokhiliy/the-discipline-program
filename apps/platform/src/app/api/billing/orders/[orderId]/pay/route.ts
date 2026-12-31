import { NextResponse } from "next/server";

import {
  type AuthenticatedHandler,
  getRole,
  parseRequest,
  RATE_LIMIT_TIER,
  type RouteHandler,
  withAuthRateLimit,
} from "@repo/api-routes";
import { billingEmailApi, billingOrderApi } from "@repo/api-server/billing";
import { AUTH_ROUTES } from "@repo/auth";
import { orderIdParamsSchema } from "@repo/contracts/billing/purchase";
import { UserRole } from "@repo/contracts/iam/auth";

import { LANGUAGE_PARAM } from "@app/lib/language-choice";
import { afterAnswer } from "@app/lib/server/after-answer";
import { withAuthenticated } from "@app/lib/server/auth";
import { paymentsDownUrl } from "@app/lib/server/site-origin";

export const maxDuration = 300;

const SEE_OTHER = 303;
const UNAUTHORIZED = 401;

const leadTo = (location: string | URL): Response => NextResponse.redirect(location, SEE_OTHER);

const loginUrlOf = (request: Request, orderId: string, language: string | null): URL => {
  const url = new URL(AUTH_ROUTES.LOGIN, request.url);

  url.searchParams.set("callbackUrl", `/athlete/checkout/${orderId}`);

  if (language !== null) {
    url.searchParams.set(LANGUAGE_PARAM, language);
  }

  return url;
};

const openOrder: AuthenticatedHandler = async (request, context, userId) => {
  if (getRole() !== UserRole.ATHLETE) {
    return leadTo(new URL("/", request.url));
  }

  const { orderId } = parseRequest(orderIdParamsSchema, await context.params);

  afterAnswer(() => billingEmailApi.sendSoon());

  const { location } = await billingOrderApi.openForAthlete(orderId, userId);

  return leadTo(location);
};

const openForSession = withAuthenticated(withAuthRateLimit(openOrder, RATE_LIMIT_TIER.API));

const leadOnward: RouteHandler = async (request, context) => {
  const answer = await openForSession(request, context);

  if (answer.status === UNAUTHORIZED) {
    const { orderId } = orderIdParamsSchema.parse(await context.params);

    return leadTo(loginUrlOf(request, orderId, await billingOrderApi.readLanguage(orderId)));
  }

  return answer.status === SEE_OTHER ? answer : leadTo(paymentsDownUrl());
};

export const GET: RouteHandler = async (request, context) => {
  const response = await leadOnward(request, context);

  response.headers.set("Cache-Control", "no-store");

  return response;
};
