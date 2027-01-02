import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getRateLimiter,
  type RateLimiterPort,
  type RateLimitResult,
  setRateLimiter,
} from "@repo/api-routes";

import { watchLog } from "@app/test/preview";

import { GET } from "./route";

const { baseEnv, revalidatePath } = vi.hoisted(() => {
  const env: { REVALIDATE_SECRET?: string | undefined } = {};

  return {
    baseEnv: env,
    revalidatePath: vi.fn<(path: string, type?: "layout" | "page") => void>(),
  };
});

vi.mock("@repo/env/base", () => ({ baseEnv }));
vi.mock("next/cache", () => ({ revalidatePath }));

const SECRET = "synthetic-shared-secret-0123456789";
const SAME_LENGTH = "synthetic-shared-secret-0123456780";
const ADDRESS = "203.0.113.7";
const MINUTE_MS = 60_000;
const RIGHT = `Bearer ${SECRET}`;

const get = (query: string, authorization?: string): Promise<Response> =>
  GET(
    new Request(`https://site.test/api/revalidate${query}`, {
      headers: {
        "x-vercel-forwarded-for": ADDRESS,
        ...(authorization === undefined ? {} : { authorization }),
      },
    }),
    { params: Promise.resolve({}) },
  );

const check = vi.fn<RateLimiterPort["check"]>();
const previousLimiter = getRateLimiter();

const resultOf = (allowed: boolean, limit: number): RateLimitResult => ({
  allowed,
  limit,
  remaining: 0,
  resetAt: Date.now() + MINUTE_MS,
});

let readLog: () => string;

beforeEach(() => {
  vi.stubEnv("VERCEL_ENV", "production");
  baseEnv.REVALIDATE_SECRET = SECRET;
  revalidatePath.mockReset();
  check.mockReset().mockImplementation(async (_key, limit) => resultOf(true, limit));
  setRateLimiter({ check });
  readLog = watchLog();
});

afterEach(() => {
  if (previousLimiter) {
    setRateLimiter(previousLimiter);
  }

  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the secret of the revalidation", () => {
  it.each([undefined, `Bearer ${SAME_LENGTH}`])(
    "is refused in the address, whatever the header says: %s",
    async (authorization) => {
      const response = await get(`?path=%2Fabout&secret=${SECRET}`, authorization);

      expect(response.status).toBe(401);
      expect(revalidatePath).not.toHaveBeenCalled();
      expect(readLog()).not.toContain(SECRET);
    },
  );

  it.each([
    ["a wrong value of the same length", SECRET, `Bearer ${SAME_LENGTH}`],
    ["a shorter value", SECRET, `Bearer ${SECRET.slice(0, -1)}`],
    ["a longer value", SECRET, `Bearer ${SECRET}0`],
    ["the right value while the site has no secret", undefined, RIGHT],
    ["the word undefined while the site has no secret", undefined, "Bearer undefined"],
    ["an empty bearer while the secret of the site is empty", "", "Bearer "],
  ])("is not %s", async (_name, secret, authorization) => {
    baseEnv.REVALIDATE_SECRET = secret;

    expect((await get("?path=%2Fabout", authorization)).status).toBe(401);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("is looked at before the query is", async () => {
    expect((await get("?path=about", `Bearer ${SAME_LENGTH}`)).status).toBe(401);
  });

  it("does not make a wrong type right", async () => {
    expect((await get("?path=%2Fabout&type=page", RIGHT)).status).toBe(400);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("the limit of the revalidation", () => {
  it.each([
    ["the right secret", RIGHT],
    ["a wrong one", `Bearer ${SAME_LENGTH}`],
  ])("answers 429 before the secret is looked at: %s", async (_name, authorization) => {
    check.mockImplementation(async (_key, limit) => resultOf(false, limit));

    const response = await get("?path=%2Fabout", authorization);

    expect(response.status).toBe(429);
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("is 30 a minute for each address, in a counter of its own", async () => {
    expect((await get("?path=%2Fabout", RIGHT)).status).toBe(200);
    expect(check).toHaveBeenCalledExactlyOnceWith(`revalidate:${ADDRESS}`, 30, MINUTE_MS);
  });

  it("lets the request through when it cannot be counted", async () => {
    check.mockRejectedValue(new Error("Synthetic limiter failure"));

    expect((await get("?path=%2Fabout", RIGHT)).status).toBe(200);
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith("/about", undefined);
  });
});
