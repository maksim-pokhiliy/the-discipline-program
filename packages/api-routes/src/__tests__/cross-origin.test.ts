import { describe, expect, it, vi } from "vitest";

import { TooManyRequestsError } from "@repo/errors";

import { createCrossOrigin } from "../cross-origin";
import { withPublicRoute } from "../route-helpers";
import type { RouteHandler } from "../types";

const SITE = "https://site.example.test";
const ALLOW_HEADERS = [
  "access-control-allow-origin",
  "access-control-allow-credentials",
  "access-control-allow-methods",
  "access-control-allow-headers",
];

const OTHER_ORIGINS = [
  ["another origin", "https://another.example.test"],
  ["an origin that is not told", "null"],
  ["the site's name with another scheme", "http://site.example.test"],
  ["the site's name with another port", "https://site.example.test:8443"],
  ["an origin that begins like the site", "https://site.example.test.another.test"],
] as const;

const context = { params: Promise.resolve(undefined) };

const requestFrom = (origin: string | null, method = "POST"): Request =>
  new Request("https://platform.example.test/api/billing/orders", {
    method,
    headers: origin === null ? {} : { origin },
  });

const answering =
  (status: number, headers: Record<string, string> = {}): RouteHandler =>
  async () =>
    new Response(JSON.stringify({ status }), { status, headers });

const varyOf = (response: Response): string[] =>
  (response.headers.get("vary") ?? "").split(",").map((name) => name.trim().toLowerCase());

const listOf = (response: Response, name: string): string[] =>
  (response.headers.get(name) ?? "")
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .sort();

const allowHeadersOf = (response: Response): string[] =>
  ALLOW_HEADERS.filter((name) => response.headers.has(name));

describe("a request of the site", () => {
  it.each([200, 400, 404, 429, 500])("can be read by the site: %s", async (status) => {
    const { guard } = createCrossOrigin({ origin: SITE });
    const response = await guard(answering(status, { "retry-after": "7" }))(
      requestFrom(SITE),
      context,
    );

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ status });
    expect(response.headers.get("access-control-allow-origin")).toBe(SITE);
    expect(varyOf(response)).toContain("origin");
    expect(listOf(response, "access-control-expose-headers")).toEqual([
      "retry-after",
      "x-request-id",
    ]);
    expect(response.headers.get("retry-after")).toBe("7");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.has("access-control-allow-credentials")).toBe(false);
  });

  it("can read the 429 that the public route makes of an error", async () => {
    const { guard } = createCrossOrigin({ origin: SITE });
    const refusing = withPublicRoute(async () => {
      throw new TooManyRequestsError("Too many requests", { retryAfter: 42 });
    });
    const response = await guard(refusing)(requestFrom(SITE), context);

    expect(response.status).toBe(429);
    expect(response.headers.get("access-control-allow-origin")).toBe(SITE);
    expect(response.headers.get("retry-after")).toBe("42");
    expect(response.headers.get("x-request-id")).toEqual(expect.any(String));
  });

  it("keeps what the handler has put into Vary, and stores nothing whatever the handler says", async () => {
    const { guard } = createCrossOrigin({ origin: SITE });
    const response = await guard(
      answering(200, { vary: "Accept-Encoding", "cache-control": "public, max-age=60" }),
    )(requestFrom(SITE), context);

    expect(varyOf(response).sort()).toEqual(["accept-encoding", "origin"]);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});

describe("a request of another origin", () => {
  it.each(OTHER_ORIGINS)("is refused before the handler: %s", async (_name, origin) => {
    const { guard } = createCrossOrigin({ origin: SITE });
    const handler = vi.fn(answering(200));
    const response = await guard(handler)(requestFrom(origin), context);

    expect(response.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
    expect(allowHeadersOf(response)).toEqual([]);
    expect(varyOf(response)).toContain("origin");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});

describe("a request that names no origin", () => {
  it("gets the answer of the handler without a header that allows an origin", async () => {
    const { guard } = createCrossOrigin({ origin: SITE });
    const response = await guard(answering(404))(requestFrom(null), context);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ status: 404 });
    expect(allowHeadersOf(response)).toEqual([]);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});

describe("a preflight", () => {
  it("allows the site a POST with a body of JSON and an idempotency key, for ten minutes", async () => {
    const { preflight } = createCrossOrigin({ origin: SITE });
    const response = await preflight(requestFrom(SITE, "OPTIONS"), context);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(response.headers.get("access-control-allow-origin")).toBe(SITE);
    expect(listOf(response, "access-control-allow-methods")).toEqual(["post"]);
    expect(listOf(response, "access-control-allow-headers")).toEqual([
      "content-type",
      "idempotency-key",
    ]);
    expect(response.headers.get("access-control-max-age")).toBe("600");
    expect(varyOf(response)).toContain("origin");
    expect(response.headers.has("access-control-allow-credentials")).toBe(false);
  });

  it.each(OTHER_ORIGINS)("allows nothing to %s", async (_name, origin) => {
    const { preflight } = createCrossOrigin({ origin: SITE });
    const response = await preflight(requestFrom(origin, "OPTIONS"), context);

    expect(response.status).toBe(403);
    expect(allowHeadersOf(response)).toEqual([]);
  });
});
