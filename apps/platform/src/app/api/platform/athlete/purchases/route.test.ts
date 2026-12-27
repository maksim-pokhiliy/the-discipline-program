import { type NextAuthOptions } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NotForSaleError } from "@repo/errors";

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

const { getSession, start } = vi.hoisted(() => ({
  getSession: vi.fn<() => Promise<unknown>>(),
  start: vi.fn<(userId: string, request: unknown) => Promise<unknown>>(),
}));

vi.mock("next-auth/next", () => ({ getServerSession: () => getSession() }));
vi.mock("@app/lib/server/auth", async () => {
  const { createAuthWrappers } = await import("@repo/api-routes/auth");
  const authOptions: NextAuthOptions = { providers: [] };

  return createAuthWrappers(authOptions);
});
vi.mock("@repo/api-server/billing", () => ({ billingPurchaseApi: { start } }));

import { POST } from "./route";

const PATH = "/api/platform/athlete/purchases";
const BODY = { priceId: "clz00000000000000000prc1", autoRenew: true };
const ANSWER = {
  pageUrl: "https://pay.monobank.test/synthetic-invoice-0001",
  expiresAt: new Date("2027-03-10T13:00:00.000Z"),
  alreadyPaid: [],
};
const ANSWER_AS_JSON = { ...ANSWER, expiresAt: "2027-03-10T13:00:00.000Z" };

const post = (body: Record<string, unknown>, headers?: Record<string, string>) =>
  POST(postRequest(PATH, body, headers), routeContext());

beforeEach(() => {
  start.mockReset().mockResolvedValue(ANSWER);
  getSession.mockReset().mockResolvedValue(ATHLETE_SESSION);
  installRateLimiter();
  installIdempotencyStore();
});

describe("POST /api/platform/athlete/purchases", () => {
  it("answers 201 with the page of the signed-in athlete's purchase", async () => {
    const response = await post(BODY);

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(ANSWER_AS_JSON);
    expect(start).toHaveBeenCalledExactlyOnceWith(ATHLETE_ID, BODY);
  });

  it("answers a refusal with its code and its details", async () => {
    start.mockRejectedValue(new NotForSaleError(undefined, { reason: "NO_PLAN" }));

    const response = await post(BODY);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "NOT_FOR_SALE", details: { reason: "NO_PLAN" } },
    });
  });

  it("refuses a body that names an amount and starts nothing", async () => {
    const response = await post({ ...BODY, amountCents: 1 });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
    expect(start).not.toHaveBeenCalled();
  });

  it.each<[name: string, session: TestSession, status: number]>([
    ["no session", null, 401],
    ["an administrator", ADMIN_SESSION, 403],
  ])("refuses %s and starts nothing", async (_name, session, status) => {
    getSession.mockResolvedValue(session);

    expect((await post(BODY)).status).toBe(status);
    expect(start).not.toHaveBeenCalled();
  });

  it("counts against the athlete's limit of 100 requests a minute", async () => {
    const checks = installRateLimiter();

    await post(BODY);

    expect(checks).toEqual([{ key: `user:${ATHLETE_ID}`, limit: 100, windowMs: 60_000 }]);
  });

  it("replays the answer of a finished purchase for the same Idempotency-Key", async () => {
    const headers = { "Idempotency-Key": "synthetic-key-0001" };
    const first = await post(BODY, headers);
    const second = await post(BODY, headers);

    expect(start).toHaveBeenCalledTimes(1);
    expect(second.status).toBe(201);
    expect(second.headers.get("Idempotency-Replayed")).toBe("true");
    expect(await second.json()).toEqual(await first.json());
  });
});
