import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  type CachedResponse,
  type RouteHandler,
  setIdempotencyStore,
  setRateLimiter,
} from "@repo/api-routes";

import { installIdempotencyStore, installRateLimiter } from "@app/test/athlete-route";
import { EMAIL, ORDERS_PATH, postFrom, SECRET, SITE, START_BODY } from "@app/test/order-routes";

type Work = (input: unknown) => Promise<unknown>;

const { baseEnv, work } = vi.hoisted(() => ({
  baseEnv: {
    NODE_ENV: "test",
    NEXT_PUBLIC_MARKETING_URL: "https://site.example.test",
    NEXT_PUBLIC_PLATFORM_URL: "https://platform.example.test",
    NEXT_PUBLIC_APP_URL: "https://platform.example.test",
  },
  work: {
    start: vi.fn<Work>(),
    readStatus: vi.fn<Work>(),
    askBank: vi.fn<Work>(),
    fixEmail: vi.fn<Work>(),
    sendLetter: vi.fn<Work>(),
  },
}));

vi.mock("@repo/env/base", () => ({ baseEnv }));
vi.mock("@repo/api-server/billing", () => ({
  billingOrderApi: work,
  billingEmailApi: { sendSoon: async () => undefined },
}));

import * as emailRoute from "./email/route";
import * as letterRoute from "./letter/route";
import * as startRoute from "./route";
import * as statusRoute from "./status/route";

const MINUTE_MS = 60_000;
const PAGE = { outcome: "PAGE", expiresAt: "2027-03-10T13:00:00.000Z" };
const pageOf = (number: number) => ({ ...PAGE, pageUrl: `https://pay.monobank.test/${number}` });

type LimitedRoute = {
  name: string;
  limit: number;
  post: RouteHandler;
  path: string;
  body: Record<string, unknown>;
  api: typeof work.start;
};

const START: LimitedRoute = {
  name: "the start",
  limit: 10,
  post: startRoute.POST,
  path: ORDERS_PATH,
  body: START_BODY,
  api: work.start,
};
const STATUS: LimitedRoute = {
  name: "the status",
  limit: 60,
  post: statusRoute.POST,
  path: `${ORDERS_PATH}/status`,
  body: { secret: SECRET },
  api: work.readStatus,
};
const ANOTHER_ADDRESS: LimitedRoute = {
  name: "another address",
  limit: 10,
  post: emailRoute.POST,
  path: `${ORDERS_PATH}/email`,
  body: { secret: SECRET, email: EMAIL },
  api: work.fixEmail,
};
const LETTER: LimitedRoute = {
  name: "the letter",
  limit: 10,
  post: letterRoute.POST,
  path: `${ORDERS_PATH}/letter`,
  body: { secret: SECRET },
  api: work.sendLetter,
};
const ROUTES = [START, STATUS, ANOTHER_ADDRESS, LETTER];

const checksOf = async ({ post, path, body }: LimitedRoute, overrides = {}) => {
  const checks = installRateLimiter();

  await postFrom(post, path, { ...body, ...overrides });

  return checks;
};

beforeEach(() => {
  installRateLimiter();
  installIdempotencyStore();
  work.start.mockReset().mockResolvedValue(pageOf(1));
  work.readStatus.mockReset().mockResolvedValue({ state: "CHECKING", locale: "uk" });
  work.askBank.mockReset().mockResolvedValue(undefined);
  work.fixEmail.mockReset().mockResolvedValue({ outcome: "FIXED", email: EMAIL });
  work.sendLetter.mockReset().mockResolvedValue({ outcome: "SENT" });
});

describe("the limits of a minute", () => {
  it.each(ROUTES)("count a caller of $name up to $limit", async (route) => {
    const [ofCaller] = await checksOf(route);

    expect(ofCaller).toMatchObject({ limit: route.limit, windowMs: MINUTE_MS });
  });

  it("count the address of a start up to 5 as well, however it is spelled, apart from the sign-in", async () => {
    const [, ...ofAddress] = await checksOf(START);
    const [, ...ofSpelled] = await checksOf(START, { email: `  ${EMAIL.toUpperCase()} ` });

    expect(ofAddress).toEqual([
      { key: expect.stringContaining(EMAIL), limit: 5, windowMs: MINUTE_MS },
    ]);
    expect(ofSpelled).toEqual(ofAddress);
    expect(ofAddress[0]?.key).not.toBe(`auth:${EMAIL}`);
  });

  it("are counted apart: each of the four routes has a bucket of its own, and none is of the routes of today", async () => {
    const keys: (string | undefined)[] = [];

    for (const route of ROUTES) {
      const [ofCaller] = await checksOf(route);

      keys.push(ofCaller?.key);
    }

    expect(keys.filter((key) => key === undefined || key.startsWith("ip:"))).toEqual([]);
    expect(new Set(keys).size).toBe(ROUTES.length);
  });

  it.each(ROUTES)(
    "answer 429 that the site can read, and nothing is done: $name",
    async (route) => {
      setRateLimiter({
        check: async (_key, limit) => ({
          allowed: false,
          limit,
          remaining: 0,
          resetAt: Date.now() + MINUTE_MS,
        }),
      });

      const response = await postFrom(route.post, route.path, route.body);
      const retryAfter = Number(response.headers.get("retry-after"));

      expect(response.status).toBe(429);
      expect(await response.json()).toMatchObject({ error: { code: "TOO_MANY_REQUESTS" } });
      expect(response.headers.get("access-control-allow-origin")).toBe(SITE);
      expect(retryAfter).toBeGreaterThan(0);
      expect(retryAfter).toBeLessThanOrEqual(60);
      expect(route.api).not.toHaveBeenCalled();
    },
  );
});

describe("a repeated idempotency key", () => {
  it("is answered anew, and the store keeps nothing", async () => {
    const kept: CachedResponse[] = [];
    const headers = { "idempotency-key": "11111111-2222-4333-8444-555555555555" };

    setIdempotencyStore({
      lookup: async () => ({ kind: "miss" }),
      persist: async ({ response }) => {
        kept.push(response);

        return { status: "persisted" };
      },
    });
    work.start.mockResolvedValueOnce(pageOf(1)).mockResolvedValueOnce(pageOf(2));

    const answers = [
      await postFrom(START.post, START.path, START.body, headers),
      await postFrom(START.post, START.path, START.body, headers),
    ];

    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect(await Promise.all(answers.map((answer) => answer.json()))).toEqual([
      pageOf(1),
      pageOf(2),
    ]);
    expect(kept).toEqual([]);
  });

  it("is not answered from what the store holds", async () => {
    setIdempotencyStore({
      lookup: async () => ({
        kind: "replay",
        cached: { status: 200, body: pageOf(7), headers: {}, createdAt: new Date() },
      }),
      persist: async () => ({ status: "persisted" }),
    });

    const response = await postFrom(START.post, START.path, START.body, {
      "idempotency-key": "11111111-2222-4333-8444-555555555555",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(pageOf(1));
  });
});
