import { type NextAuthOptions } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ADMIN_SESSION,
  ATHLETE_ID,
  ATHLETE_SESSION,
  getRequest,
  installRateLimiter,
  routeContext,
  type TestSession,
} from "@app/test/athlete-route";
import { ATHLETE_SUBSCRIPTION, ATHLETE_SUBSCRIPTION_AS_JSON } from "@app/test/athlete-subscription";

const { getSession, list } = vi.hoisted(() => ({
  getSession: vi.fn<() => Promise<unknown>>(),
  list: vi.fn<(userId: string) => Promise<unknown>>(),
}));

vi.mock("next-auth/next", () => ({ getServerSession: () => getSession() }));
vi.mock("@app/lib/server/auth", async () => {
  const { createAuthWrappers } = await import("@repo/api-routes/auth");
  const authOptions: NextAuthOptions = { providers: [] };

  return createAuthWrappers(authOptions);
});
vi.mock("@repo/api-server/billing", () => ({ billingSubscriptionApi: { list } }));

import { GET } from "./route";

const get = () => GET(getRequest("/api/platform/athlete/subscriptions"), routeContext());

beforeEach(() => {
  list.mockReset().mockResolvedValue({ subscriptions: [ATHLETE_SUBSCRIPTION] });
  getSession.mockReset().mockResolvedValue(ATHLETE_SESSION);
  installRateLimiter();
});

describe("GET /api/platform/athlete/subscriptions", () => {
  it("answers 200 with the signed-in athlete's subscriptions", async () => {
    const response = await get();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ subscriptions: [ATHLETE_SUBSCRIPTION_AS_JSON] });
    expect(list).toHaveBeenCalledExactlyOnceWith(ATHLETE_ID);
  });

  it.each<[name: string, session: TestSession, status: number]>([
    ["no session", null, 401],
    ["an administrator", ADMIN_SESSION, 403],
  ])("refuses %s and lists nothing", async (_name, session, status) => {
    getSession.mockResolvedValue(session);

    expect((await get()).status).toBe(status);
    expect(list).not.toHaveBeenCalled();
  });

  it("counts against the athlete's limit of 100 requests a minute", async () => {
    const checks = installRateLimiter();

    await get();

    expect(checks).toEqual([{ key: `user:${ATHLETE_ID}`, limit: 100, windowMs: 60_000 }]);
  });
});
