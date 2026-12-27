import { type NextAuthOptions } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ADMIN_SESSION,
  ATHLETE_ID,
  ATHLETE_SESSION,
  installRateLimiter,
  postRequest,
  routeContext,
  type TestSession,
} from "@app/test/athlete-route";
import { ATHLETE_SUBSCRIPTION, ATHLETE_SUBSCRIPTION_AS_JSON } from "@app/test/athlete-subscription";

const { getSession, cancel } = vi.hoisted(() => ({
  getSession: vi.fn<() => Promise<unknown>>(),
  cancel: vi.fn<(userId: string, subscriptionId: string) => Promise<unknown>>(),
}));

vi.mock("next-auth/next", () => ({ getServerSession: () => getSession() }));
vi.mock("@app/lib/server/auth", async () => {
  const { createAuthWrappers } = await import("@repo/api-routes/auth");
  const authOptions: NextAuthOptions = { providers: [] };

  return createAuthWrappers(authOptions);
});
vi.mock("@repo/api-server/billing", () => ({ billingSubscriptionApi: { cancel } }));

import { POST } from "./route";

const post = (subscriptionId: string = ATHLETE_SUBSCRIPTION.id) =>
  POST(
    postRequest(`/api/platform/athlete/subscriptions/${subscriptionId}/cancel`),
    routeContext({ subscriptionId }),
  );

beforeEach(() => {
  cancel.mockReset().mockResolvedValue(ATHLETE_SUBSCRIPTION);
  getSession.mockReset().mockResolvedValue(ATHLETE_SESSION);
  installRateLimiter();
});

describe("POST /api/platform/athlete/subscriptions/[subscriptionId]/cancel", () => {
  it("answers 200 with the cancelled subscription", async () => {
    const response = await post();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(ATHLETE_SUBSCRIPTION_AS_JSON);
    expect(cancel).toHaveBeenCalledExactlyOnceWith(ATHLETE_ID, ATHLETE_SUBSCRIPTION.id);
  });

  it("refuses an id that is not a cuid and cancels nothing", async () => {
    const response = await post("not-a-cuid");

    expect(response.status).toBe(400);
    expect(cancel).not.toHaveBeenCalled();
  });

  it.each<[name: string, session: TestSession, status: number]>([
    ["no session", null, 401],
    ["an administrator", ADMIN_SESSION, 403],
  ])("refuses %s and cancels nothing", async (_name, session, status) => {
    getSession.mockResolvedValue(session);

    expect((await post()).status).toBe(status);
    expect(cancel).not.toHaveBeenCalled();
  });

  it("counts against the athlete's limit of 100 requests a minute", async () => {
    const checks = installRateLimiter();

    await post();

    expect(checks).toEqual([{ key: `user:${ATHLETE_ID}`, limit: 100, windowMs: 60_000 }]);
  });
});
