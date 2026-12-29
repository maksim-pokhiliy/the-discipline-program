import { type NextAuthOptions } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setRateLimiter } from "@repo/api-routes";
import { type RetryChargeResponse } from "@repo/contracts/billing/subscription";
import {
  type AppError,
  BadGatewayError,
  ConflictError,
  NotFoundError,
  PaymentProcessingError,
  PaymentsUnavailableError,
} from "@repo/errors";

import {
  ADMIN_SESSION,
  ATHLETE_ID,
  ATHLETE_SESSION,
  installIdempotencyStore,
  installRateLimiter,
  postRequest,
  routeContext,
  type TestSession,
} from "@app/test/athlete-route";

const { getSession, retry, sendSoon } = vi.hoisted(() => ({
  getSession: vi.fn<() => Promise<unknown>>(),
  retry: vi.fn<(userId: string, subscriptionId: string) => Promise<unknown>>(),
  sendSoon: vi.fn<() => Promise<void>>(),
}));

vi.mock("next-auth/next", () => ({ getServerSession: () => getSession() }));
vi.mock("@app/lib/server/auth", async () => {
  const { createAuthWrappers } = await import("@repo/api-routes/auth");
  const authOptions: NextAuthOptions = { providers: [] };

  return createAuthWrappers(authOptions);
});
vi.mock("@repo/api-server/billing", () => ({
  billingRetryApi: { retry },
  billingEmailApi: { sendSoon },
}));

import { maxDuration, POST } from "./route";

const SUBSCRIPTION_ID = "clz00000000000000000sub1";
const CONFIRM = {
  outcome: "CONFIRM",
  pageUrl: "https://pay.monobank.test/synthetic-confirmation",
  expiresAt: new Date("2027-03-10T13:00:00.000Z"),
} satisfies RetryChargeResponse;

const post = (subscriptionId = SUBSCRIPTION_ID, headers?: Record<string, string>) =>
  POST(
    postRequest(`/api/platform/athlete/subscriptions/${subscriptionId}/retry`, undefined, headers),
    routeContext({ subscriptionId }),
  );

beforeEach(() => {
  retry.mockReset().mockResolvedValue({ outcome: "PAID" });
  getSession.mockReset().mockResolvedValue(ATHLETE_SESSION);
  installRateLimiter();
  installIdempotencyStore();
});

describe("POST /api/platform/athlete/subscriptions/[subscriptionId]/retry", () => {
  it.each<[outcome: string, answer: RetryChargeResponse, json: Record<string, unknown>]>([
    ["PAID", { outcome: "PAID" }, { outcome: "PAID" }],
    ["DECLINED", { outcome: "DECLINED" }, { outcome: "DECLINED" }],
    ["CONFIRM", CONFIRM, { ...CONFIRM, expiresAt: "2027-03-10T13:00:00.000Z" }],
    ["IN_PROGRESS", { outcome: "IN_PROGRESS" }, { outcome: "IN_PROGRESS" }],
  ])("answers 200 with the outcome %s", async (_outcome, answer, json) => {
    retry.mockResolvedValue(answer);

    const response = await post();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(json);
    expect(retry).toHaveBeenCalledExactlyOnceWith(ATHLETE_ID, SUBSCRIPTION_ID);
  });

  it.each<[name: string, error: AppError, status: number, body: Record<string, unknown>]>([
    [
      "a refusal with its reason",
      new ConflictError(undefined, { reason: "NO_ATTEMPTS_LEFT" }),
      409,
      { code: "ALREADY_EXISTS", details: { reason: "NO_ATTEMPTS_LEFT" } },
    ],
    ["a payment in progress", new PaymentProcessingError(), 409, { code: "PAYMENT_PROCESSING" }],
    ["a foreign subscription", new NotFoundError("Not found"), 404, { code: "NOT_FOUND" }],
    [
      "payments that are not available",
      new PaymentsUnavailableError(),
      503,
      { code: "PAYMENTS_UNAVAILABLE" },
    ],
    ["a refusal of the bank", new BadGatewayError("Not taken"), 502, { code: "BAD_GATEWAY" }],
  ])("answers %s", async (_name, error, status, body) => {
    retry.mockRejectedValue(error);

    const response = await post();

    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error: body });
  });

  it("refuses an id that is not a cuid and charges nothing", async () => {
    expect((await post("not-a-cuid")).status).toBe(400);
    expect(retry).not.toHaveBeenCalled();
  });

  it.each<[name: string, session: TestSession, status: number]>([
    ["no session", null, 401],
    ["an administrator", ADMIN_SESSION, 403],
  ])("refuses %s and charges nothing", async (_name, session, status) => {
    getSession.mockResolvedValue(session);

    expect((await post()).status).toBe(status);
    expect(retry).not.toHaveBeenCalled();
  });

  it("answers 429 over the limit of 100 requests a minute and charges nothing", async () => {
    const checks: unknown[] = [];

    setRateLimiter({
      check: async (key, limit, windowMs) => {
        checks.push({ key, limit, windowMs });

        return { allowed: false, limit, remaining: 0, resetAt: Date.now() + windowMs };
      },
    });

    expect((await post()).status).toBe(429);
    expect(checks).toEqual([{ key: `user:${ATHLETE_ID}`, limit: 100, windowMs: 60_000 }]);
    expect(retry).not.toHaveBeenCalled();
  });

  it("replays the answer for the same Idempotency-Key without a second charge", async () => {
    const headers = { "Idempotency-Key": "synthetic-key-0001" };

    retry.mockResolvedValueOnce(CONFIRM).mockResolvedValueOnce({ outcome: "IN_PROGRESS" });

    const first = await post(SUBSCRIPTION_ID, headers);
    const second = await post(SUBSCRIPTION_ID, headers);

    expect(retry).toHaveBeenCalledTimes(1);
    expect(second.status).toBe(200);
    expect(second.headers.get("Idempotency-Replayed")).toBe("true");
    expect(await second.json()).toEqual(await first.json());
  });

  it("may take 300 seconds", () => {
    expect(maxDuration).toBe(300);
  });
});
