import { type NextAuthOptions } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ATHLETE_ID,
  ATHLETE_SESSION,
  installIdempotencyStore,
  installRateLimiter,
  postRequest,
  routeContext,
} from "@app/test/athlete-route";

const { start } = vi.hoisted(() => ({
  start: vi.fn<(userId: string, request: unknown) => Promise<unknown>>(),
}));

vi.mock("next-auth/next", () => ({ getServerSession: async () => ATHLETE_SESSION }));
vi.mock("@app/lib/server/auth", async () => {
  const { createAuthWrappers } = await import("@repo/api-routes/auth");
  const authOptions: NextAuthOptions = { providers: [] };

  return createAuthWrappers(authOptions);
});
vi.mock("@repo/api-server/billing", () => ({ billingPurchaseApi: { start } }));

import { maxDuration, POST } from "./route";

const BODY = { priceId: "clz00000000000000000prc1", autoRenew: false };
const GRANTED = { pageUrl: null, expiresAt: null, alreadyPaid: [] };

beforeEach(() => {
  start.mockReset().mockResolvedValue(GRANTED);
  installRateLimiter();
  installIdempotencyStore();
});

describe("POST /api/platform/athlete/purchases for a product that costs nothing", () => {
  it("answers 201 with no page and no end of one", async () => {
    const response = await POST(
      postRequest("/api/platform/athlete/purchases", BODY),
      routeContext(),
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(GRANTED);
    expect(start).toHaveBeenCalledExactlyOnceWith(ATHLETE_ID, BODY);
  });
});

describe("the route of a purchase", () => {
  it("may take 300 seconds", () => {
    expect(maxDuration).toBe(300);
  });
});
