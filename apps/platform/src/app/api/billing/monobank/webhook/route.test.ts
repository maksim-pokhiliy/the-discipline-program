import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setRateLimiter } from "@repo/api-routes";
import {
  type AppError,
  BadGatewayError,
  PaymentsUnavailableError,
  TimeoutError,
  UnauthorizedError,
} from "@repo/errors";

import { installRateLimiter, routeContext } from "@app/test/athlete-route";

const { receive } = vi.hoisted(() => ({
  receive: vi.fn<(webhook: unknown) => Promise<void>>(),
}));

vi.mock("@repo/api-server/billing", () => ({ billingWebhookApi: { receive } }));

import { maxDuration, POST } from "./route";

const ADDRESS = "https://platform.example.test/api/billing/monobank/webhook";
const RAW_BODY = '{ "invoiceId":"synthetic-invoice-0001",\t"destination":"Програма, 4 тижні" }\n';
const SIGNATURE = "c3ludGhldGljLXNpZ25hdHVyZQ==";

const post = (headers: Record<string, string> = { "x-sign": SIGNATURE }) =>
  POST(
    new Request(ADDRESS, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-vercel-forwarded-for": "203.0.113.7",
        ...headers,
      },
      body: RAW_BODY,
    }),
    routeContext(),
  );

const REFUSALS: [name: string, error: AppError, status: number][] = [
  ["a forged message", new UnauthorizedError("The signature is not valid"), 401],
  ["missing variables", new PaymentsUnavailableError(), 503],
  ["an unconfirmed payment", new BadGatewayError("Not confirmed", { purchaseId: "hidden" }), 502],
  ["a silent Monobank", new TimeoutError("monobank did not answer in time"), 504],
];

beforeEach(() => {
  receive.mockReset().mockResolvedValue(undefined);
  installRateLimiter();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/billing/monobank/webhook", () => {
  it("answers a worked message without a session", async () => {
    const response = await post();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });
  });

  it("hands over the exact text of the body and its signature", async () => {
    await post();

    expect(receive).toHaveBeenCalledExactlyOnceWith({ rawBody: RAW_BODY, signature: SIGNATURE });
  });

  it("hands over an empty signature when the header is missing", async () => {
    await post({});

    expect(receive).toHaveBeenCalledExactlyOnceWith({ rawBody: RAW_BODY, signature: "" });
  });

  it.each(REFUSALS)("answers %s with its code and message alone", async (_name, error, status) => {
    receive.mockRejectedValue(error);

    const response = await post();

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({
      error: { code: error.code, message: error.message },
    });
  });

  it("counts against a limit of 300 messages a minute for one address", async () => {
    const checks = installRateLimiter();

    vi.stubEnv("VERCEL_ENV", "preview");
    await post();

    expect(checks).toEqual([{ key: "ip:203.0.113.7", limit: 300, windowMs: 60_000 }]);
  });

  it("answers 429 over the limit and works nothing", async () => {
    setRateLimiter({
      check: async (_key, limit, windowMs) => ({
        allowed: false,
        limit,
        remaining: 0,
        resetAt: Date.now() + windowMs,
      }),
    });

    expect((await post()).status).toBe(429);
    expect(receive).not.toHaveBeenCalled();
  });

  it("may take 300 seconds", () => {
    expect(maxDuration).toBe(300);
  });
});
