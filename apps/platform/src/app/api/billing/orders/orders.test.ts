import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type RouteHandler } from "@repo/api-routes";
import {
  BadGatewayError,
  ConflictError,
  GoneError,
  NotFoundError,
  NotForSaleError,
  ServiceUnavailableError,
  TimeoutError,
  TooManyRequestsError,
} from "@repo/errors";

import {
  installIdempotencyStore,
  installRateLimiter,
  postRequest,
  routeContext,
} from "@app/test/athlete-route";
import {
  EMAIL,
  NAME,
  optionsFrom,
  ORDERS_PATH,
  OTHER_SITE,
  type Outcome,
  PLATFORM,
  postFrom,
  PROGRAM,
  SECRET,
  SITE,
  START_BODY,
  watchLogAndReports,
} from "@app/test/order-routes";

type Work = (input: unknown) => Promise<unknown>;

const { baseEnv, start, readStatus, askBank, fixEmail, sendLetter, sendSoon } = vi.hoisted(() => ({
  baseEnv: {
    NODE_ENV: "test",
    NEXT_PUBLIC_MARKETING_URL: "https://site.example.test",
    NEXT_PUBLIC_PLATFORM_URL: "https://platform.example.test",
    NEXT_PUBLIC_APP_URL: "https://platform.example.test",
  },
  start: vi.fn<Work>(),
  readStatus: vi.fn<Work>(),
  askBank: vi.fn<Work>(),
  fixEmail: vi.fn<Work>(),
  sendLetter: vi.fn<Work>(),
  sendSoon: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("@repo/env/base", () => ({ baseEnv }));
vi.mock("@repo/api-server/billing", () => ({
  billingOrderApi: { start, readStatus, askBank, fixEmail, sendLetter },
  billingEmailApi: { sendSoon },
}));

import * as emailRoute from "./email/route";
import * as letterRoute from "./letter/route";
import * as startRoute from "./route";
import * as statusRoute from "./status/route";

type OrderRoute = {
  name: string;
  path: string;
  route: { POST: RouteHandler; OPTIONS: RouteHandler };
  work: typeof start;
  body: Record<string, unknown>;
  asked: unknown;
  outcome: Outcome;
  json: Outcome;
};

const PAGE_URL = "https://pay.monobank.test/synthetic-invoice-0001";
const EXPIRES_AT = new Date("2027-03-10T13:00:00.000Z");
const ENDS_AT = new Date("2027-04-07T11:00:00.000Z");
const RECEIVED = {
  state: "RECEIVED",
  locale: "uk",
  program: PROGRAM,
  amountCents: 150_000,
  currency: "UAH",
  access: { endsAt: ENDS_AT, nextChargeAt: null },
  account: { hasPassword: false, email: EMAIL },
};

const ROUTES: OrderRoute[] = [
  {
    name: "the start",
    path: ORDERS_PATH,
    route: startRoute,
    work: start,
    body: START_BODY,
    asked: START_BODY,
    outcome: { outcome: "PAGE", pageUrl: PAGE_URL, expiresAt: EXPIRES_AT },
    json: { outcome: "PAGE", pageUrl: PAGE_URL, expiresAt: EXPIRES_AT.toISOString() },
  },
  {
    name: "the status",
    path: `${ORDERS_PATH}/status`,
    route: statusRoute,
    work: readStatus,
    body: { secret: SECRET },
    asked: SECRET,
    outcome: RECEIVED,
    json: { ...RECEIVED, access: { endsAt: ENDS_AT.toISOString(), nextChargeAt: null } },
  },
  {
    name: "another address",
    path: `${ORDERS_PATH}/email`,
    route: emailRoute,
    work: fixEmail,
    body: { secret: SECRET, email: EMAIL },
    asked: { secret: SECRET, email: EMAIL },
    outcome: { outcome: "FIXED", email: EMAIL },
    json: { outcome: "FIXED", email: EMAIL },
  },
  {
    name: "the letter",
    path: `${ORDERS_PATH}/letter`,
    route: letterRoute,
    work: sendLetter,
    body: { secret: SECRET },
    asked: SECRET,
    outcome: { outcome: "SENT" },
    json: { outcome: "SENT" },
  },
];

const ROUTES_OF_THE_SECRET = ROUTES.filter(({ work }) => work !== start);

const post = (
  { route, path, body }: OrderRoute,
  overrides: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) => postFrom(route.POST, path, { ...body, ...overrides }, headers);

let readLogAndReports: () => string;

beforeEach(() => {
  readLogAndReports = watchLogAndReports();
  installRateLimiter();
  installIdempotencyStore();
  askBank.mockReset().mockResolvedValue(undefined);
  sendSoon.mockReset().mockResolvedValue(undefined);

  for (const { work, outcome } of ROUTES) {
    work.mockReset().mockResolvedValue(outcome);
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a request of the site", () => {
  it.each(ROUTES)("is answered 200 with what billing says: $name", async (order) => {
    const response = await post(order);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(order.json);
    expect(order.work).toHaveBeenCalledExactlyOnceWith(order.asked);
    expect(response.headers.get("access-control-allow-origin")).toBe(SITE);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it.each<[string, Outcome]>([
    ["to sign in", { outcome: "SIGN_IN", signInUrl: `${PLATFORM}/athlete/checkout/order-1` }],
    ["to set the password", { outcome: "SET_PASSWORD" }],
    ["to write to us", { outcome: "WRITE_TO_US" }],
  ])("is answered %s by the start", async (_name, outcome) => {
    start.mockResolvedValue(outcome);

    const response = await postFrom(startRoute.POST, ORDERS_PATH, START_BODY);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(outcome);
  });

  it("reaches billing with the address and the name in their normal form", async () => {
    await postFrom(startRoute.POST, ORDERS_PATH, {
      ...START_BODY,
      name: `  ${NAME} `,
      email: `  ${EMAIL.toUpperCase()} `,
    });

    expect(start.mock.calls).toEqual([[START_BODY]]);
  });
});

type Refusal = [name: string, error: Error, status: number, error: Record<string, unknown>];

const REFUSALS: Refusal[] = [
  ["404", new NotFoundError("Order not found"), 404, { code: "NOT_FOUND" }],
  [
    "429 without a time",
    new TooManyRequestsError("Too many resends in 24 hours"),
    429,
    { code: "TOO_MANY_REQUESTS", message: "Too many resends in 24 hours" },
  ],
  ["503", new ServiceUnavailableError("Busy"), 503, { code: "SERVICE_UNAVAILABLE" }],
  ["500", new Error("synthetic failure"), 500, { code: "INTERNAL_SERVER_ERROR" }],
];

const REFUSALS_OF_ONE: [...Refusal, OrderRoute["name"]][] = [
  [
    "409 of a sale",
    new NotForSaleError(undefined, { reason: "FREE_PRICE" }),
    409,
    { code: "NOT_FOR_SALE", details: { reason: "FREE_PRICE" } },
    "the start",
  ],
  [
    "429 with a time",
    new TooManyRequestsError("Too many requests", { retryAfter: 42 }),
    429,
    { code: "TOO_MANY_REQUESTS", details: { retryAfter: 42 } },
    "the start",
  ],
  ["502", new BadGatewayError("The bank"), 502, {}, "the start"],
  ["504", new TimeoutError("The bank"), 504, {}, "the start"],
  ["409", new ConflictError("Changed"), 409, { code: "ALREADY_EXISTS" }, "another address"],
  ["410", new GoneError("No payment"), 410, { code: "GONE" }, "the letter"],
];

const ALL_REFUSALS = [
  ...ROUTES.flatMap(({ name: route }) =>
    REFUSALS.map((refusal): [...Refusal, string] => [...refusal, route]),
  ),
  ...REFUSALS_OF_ONE,
];

describe("a refusal", () => {
  it.each(ALL_REFUSALS.map((refusal) => ({ title: `${refusal[0]} of ${refusal[4]}`, refusal })))(
    "keeps its code and can be read by the site: $title",
    async ({ refusal: [, error, status, answered, name] }) => {
      const order = ROUTES.find((route) => route.name === name);

      if (order === undefined) {
        throw new Error(`there is no route ${name}`);
      }

      order.work.mockRejectedValue(error);

      const response = await post(order);

      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: answered });
      expect(response.headers.get("access-control-allow-origin")).toBe(SITE);
      expect(response.headers.get("cache-control")).toBe("no-store");
    },
  );

  it("tells the site after how many seconds to come back", async () => {
    start.mockRejectedValue(new TooManyRequestsError("Too many requests", { retryAfter: 42 }));

    const response = await postFrom(startRoute.POST, ORDERS_PATH, START_BODY);

    expect(response.headers.get("retry-after")).toBe("42");
    expect(response.headers.get("access-control-expose-headers")?.toLowerCase()).toContain(
      "retry-after",
    );
  });
});

const MARKER = "Zoreslava-Marker-9271";

describe("a body that does not fit", () => {
  it.each([
    ["the price", { priceId: MARKER }, "priceId"],
    ["the renewal", { autoRenew: MARKER }, "autoRenew"],
    ["the name", { name: MARKER.padEnd(121, "x") }, "name"],
    ["the address", { email: MARKER }, "email"],
    ["the language", { locale: MARKER }, "locale"],
  ])("is 400 that names the field and not its value: %s", async (_name, overrides, field) => {
    const response = await postFrom(startRoute.POST, ORDERS_PATH, { ...START_BODY, ...overrides });
    const answer = await response.text();

    expect(response.status).toBe(400);
    expect(JSON.parse(answer)).toMatchObject({
      error: { code: "VALIDATION_ERROR", issues: [{ path: field }] },
    });
    expect(answer.toLowerCase()).not.toContain(MARKER.toLowerCase());
    expect(readLogAndReports().toLowerCase()).not.toContain(MARKER.toLowerCase());
    expect(start).not.toHaveBeenCalled();
  });

  it.each(ROUTES)("is 400 when it has a key too many: $name", async (order) => {
    const response = await post(order, { amountCents: MARKER });
    const answer = await response.text();

    expect(response.status).toBe(400);
    expect(answer).toContain("VALIDATION_ERROR");
    expect(answer).not.toContain(MARKER);
    expect(order.work).not.toHaveBeenCalled();
  });

  it.each(ROUTES_OF_THE_SECRET)("is 400 without a secret: $name", async (order) => {
    const response = await post(order, { secret: "" });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR", issues: [{ path: "secret" }] },
    });
    expect(order.work).not.toHaveBeenCalled();
  });

  it.each(ROUTES)("is 400 without a word of it when it is no JSON: $name", async (order) => {
    const response = await order.route.POST(
      new Request(`${PLATFORM}${order.path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: SITE },
        body: `{"secret": ${MARKER}`,
      }),
      routeContext(),
    );

    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain(MARKER);
    expect(readLogAndReports()).not.toContain(MARKER);
    expect(order.work).not.toHaveBeenCalled();
  });
});

describe("a request that does not come from the site", () => {
  it.each(ROUTES)("is 403 before anything is counted or done: $name", async (order) => {
    const checks = installRateLimiter();
    const response = await post(order, {}, { origin: OTHER_SITE });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "FORBIDDEN" } });
    expect(response.headers.has("access-control-allow-origin")).toBe(false);
    expect(order.work).not.toHaveBeenCalled();
    expect(checks).toEqual([]);
  });

  it.each(ROUTES)(
    "is answered without a header for origins when it names none: $name",
    async (order) => {
      const response = await order.route.POST(postRequest(order.path, order.body), routeContext());

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(order.json);
      expect(response.headers.has("access-control-allow-origin")).toBe(false);
    },
  );
});

describe("a preflight", () => {
  it.each(ROUTES)("allows the site to post, and counts against no limit: $name", async (order) => {
    const checks = installRateLimiter();
    const response = await optionsFrom(order.route.OPTIONS, order.path, SITE);

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(SITE);
    expect(response.headers.get("access-control-allow-methods")).toBe("POST");
    expect(checks).toEqual([]);
    expect(order.work).not.toHaveBeenCalled();
  });

  it.each(ROUTES)("allows nothing to another origin: $name", async (order) => {
    const response = await optionsFrom(order.route.OPTIONS, order.path, OTHER_SITE);

    expect(response.status).toBe(403);
    expect(response.headers.has("access-control-allow-origin")).toBe(false);
    expect(response.headers.has("access-control-allow-methods")).toBe(false);
  });
});

describe("the log and the reports", () => {
  it.each(ROUTES)("hold nothing of the buyer, whatever happens: $name", async (order) => {
    const statuses = [(await post(order)).status];

    for (const error of [new NotFoundError("Order not found"), new Error("synthetic failure")]) {
      order.work.mockRejectedValue(error);
      statuses.push((await post(order)).status);
    }

    const written = readLogAndReports();

    expect(statuses).toEqual([200, 404, 500]);
    expect([SECRET, EMAIL, NAME].filter((word) => written.includes(word))).toEqual([]);
  });
});
