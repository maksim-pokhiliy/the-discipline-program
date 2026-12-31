import { type NextAuthOptions } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ATHLETE_SESSION,
  installIdempotencyStore,
  installRateLimiter,
  postRequest,
  routeContext,
} from "@app/test/athlete-route";
import { OTHER_SITE, SITE } from "@app/test/order-routes";

vi.mock("@repo/env/base", () => ({
  baseEnv: {
    NODE_ENV: "test",
    NEXT_PUBLIC_MARKETING_URL: "https://site.example.test",
    NEXT_PUBLIC_PLATFORM_URL: "https://platform.example.test",
    NEXT_PUBLIC_APP_URL: "https://platform.example.test",
  },
}));
vi.mock("next-auth/next", () => ({ getServerSession: async () => ATHLETE_SESSION }));
vi.mock("@app/lib/server/auth", async () => {
  const { createAuthWrappers } = await import("@repo/api-routes/auth");
  const authOptions: NextAuthOptions = { providers: [] };

  return { authOptions, ...createAuthWrappers(authOptions) };
});
vi.mock("@repo/api-server/billing", () => ({
  billingPurchaseApi: { start: async () => ({ pageUrl: null, expiresAt: null, alreadyPaid: [] }) },
  billingWebhookApi: { receive: async () => undefined },
  billingEmailApi: { sendSoon: async () => undefined },
}));
vi.mock("@repo/api-server/iam", () => ({
  iamPasswordResetApi: { request: async () => undefined },
}));

import * as resetRoute from "./auth/password-reset/request/route";
import * as webhookRoute from "./billing/monobank/webhook/route";
import * as payRoute from "./billing/orders/[orderId]/pay/route";
import * as startRoute from "./billing/orders/route";
import * as statusRoute from "./billing/orders/status/route";
import * as purchasesRoute from "./platform/athlete/purchases/route";

const ROUTES = [
  {
    name: "a purchase of a signed-in athlete",
    route: purchasesRoute,
    body: { priceId: "clz00000000000000000prc1", autoRenew: false },
    status: 201,
  },
  {
    name: "a request for a new password",
    route: resetRoute,
    body: { email: "anna@orders.test" },
    status: 200,
  },
  { name: "a message of the bank", route: webhookRoute, body: {}, status: 200 },
];

const allowHeadersOf = ({ headers }: Response): string[] =>
  [...headers.keys()].filter((name) => name.startsWith("access-control-"));

beforeEach(() => {
  installRateLimiter();
  installIdempotencyStore();
});

describe("the routes there were", () => {
  it.each(ROUTES)("answer any origin and allow none, and have no preflight: $name", async (row) => {
    const { route, body, status } = row;

    for (const origin of [SITE, OTHER_SITE]) {
      const response = await route.POST(postRequest("/api", body, { origin }), routeContext());

      expect(response.status).toBe(status);
      expect(allowHeadersOf(response)).toEqual([]);
    }

    expect(Object.keys(route)).not.toContain("OPTIONS");
  });
});

describe("the routes that wait for the bank", () => {
  it("may take five minutes: the start, the status and the way of an account holder", () => {
    expect([startRoute, statusRoute, payRoute].map(({ maxDuration }) => maxDuration)).toEqual([
      300, 300, 300,
    ]);
  });
});
