import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { RouteHandler } from "../../types";
import { createNoopRateLimiter } from "../noop-adapter";
import { getRateLimiter, setRateLimiter } from "../rate-limiter-registry";
import { withCredentialsRateLimit, withRateLimit } from "../with-rate-limit";

const TIER = { limit: 2, windowMs: 60_000 };
const WIDE_TIER = { limit: 100, windowMs: 60_000 };
const context = { params: Promise.resolve(undefined) };

const counts = new Map<string, number>();
const previous = getRateLimiter();
const previousVercelEnv = process.env.VERCEL_ENV;

beforeEach(() => {
  process.env.VERCEL_ENV = "production";
  counts.clear();
  setRateLimiter({
    check: async (key, limit, windowMs) => {
      const count = (counts.get(key) ?? 0) + 1;

      counts.set(key, count);

      return {
        allowed: count <= limit,
        limit,
        remaining: Math.max(0, limit - count),
        resetAt: Date.now() + windowMs,
      };
    },
  });
});

afterEach(() => {
  setRateLimiter(previous ?? createNoopRateLimiter());

  if (previousVercelEnv === undefined) {
    delete process.env.VERCEL_ENV;
  } else {
    process.env.VERCEL_ENV = previousVercelEnv;
  }
});

const handler: RouteHandler = async () => new Response(null, { status: 204 });

const limited = (prefix?: string): RouteHandler => withRateLimit(handler, TIER, prefix);

const limitedWithEmail = (prefix?: string): RouteHandler =>
  withCredentialsRateLimit(handler, {
    ipTier: TIER,
    identifierTier: WIDE_TIER,
    identifierFields: ["email"],
    ...(prefix === undefined ? {} : { callerKeyPrefix: prefix }),
  });

const callFrom = (route: RouteHandler, address: string) =>
  route(
    new Request("https://platform.example.test/api", {
      method: "POST",
      headers: { "content-type": "application/json", "x-vercel-forwarded-for": address },
      body: JSON.stringify({ email: `${crypto.randomUUID()}@orders.test` }),
    }),
    context,
  );

const useUp = async (route: RouteHandler, address: string): Promise<void> => {
  for (let count = 0; count < TIER.limit; count += 1) {
    expect((await callFrom(route, address)).status).toBe(204);
  }

  await expect(callFrom(route, address)).rejects.toMatchObject({ statusCode: 429 });
};

describe.each([
  ["withRateLimit", limited],
  ["withCredentialsRateLimit", limitedWithEmail],
])("%s with a prefix of the caller's key", (_name, limit) => {
  it("counts for itself: used up, it leaves the routes of today and another prefix alone", async () => {
    await useUp(limit("orders-status:"), "203.0.113.7");

    await expect(callFrom(limit(), "203.0.113.7")).resolves.toHaveProperty("status", 204);
    await expect(callFrom(limit("orders-letter:"), "203.0.113.7")).resolves.toHaveProperty(
      "status",
      204,
    );
  });

  it("counts nothing under the key of today, and still each caller for himself", async () => {
    await useUp(limit("orders-status:"), "203.0.113.7");

    expect([...counts.keys()].filter((key) => key.startsWith("ip:"))).toEqual([]);

    expect((await callFrom(limit("orders-status:"), "203.0.113.8")).status).toBe(204);
    await expect(callFrom(limit("orders-status:"), "203.0.113.7")).rejects.toMatchObject({
      statusCode: 429,
    });
  });

  it("uses the key of today without one", async () => {
    await callFrom(limit(), "203.0.113.7");

    expect([...counts.keys()].filter((key) => key.includes("203.0.113.7"))).toEqual([
      "ip:203.0.113.7",
    ]);
  });
});
