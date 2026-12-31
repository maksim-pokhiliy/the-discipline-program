import { type NextAuthOptions } from "next-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ATHLETE_SESSION,
  getRequest,
  installRateLimiter,
  routeContext,
} from "@app/test/athlete-route";
import { PLATFORM, watchLogAndReports, whereItLeads } from "@app/test/order-routes";

const { baseEnv, getSession, openForAthlete, readLanguage } = vi.hoisted(() => ({
  baseEnv: {
    NODE_ENV: "test",
    NEXT_PUBLIC_MARKETING_URL: "https://site.example.test",
    NEXT_PUBLIC_PLATFORM_URL: "https://platform.example.test",
    NEXT_PUBLIC_APP_URL: "https://platform.example.test",
  },
  getSession: vi.fn<() => Promise<unknown>>(),
  openForAthlete: vi.fn<(orderId: string, userId: string) => Promise<{ location: string }>>(),
  readLanguage: vi.fn<(orderId: string) => Promise<string | null>>(),
}));

vi.mock("@repo/env/base", () => ({ baseEnv }));
vi.mock("next-auth/next", () => ({ getServerSession: () => getSession() }));
vi.mock("@app/lib/server/auth", async () => {
  const { createAuthWrappers } = await import("@repo/api-routes/auth");
  const authOptions: NextAuthOptions = { providers: [] };

  return { authOptions, ...createAuthWrappers(authOptions) };
});
vi.mock("@repo/api-server/billing", () => ({
  billingOrderApi: { openForAthlete, readLanguage },
  billingEmailApi: { sendSoon: async () => undefined },
}));

import { GET } from "./route";

const ORDER_ID = "clz00000000000000000ord1";
const OTHER_ORDER_ID = "clz00000000000000000ord2";
const PAGE_URL = "https://pay.monobank.test/synthetic-invoice-0001";

const pay = async (orderId = ORDER_ID): Promise<Response> =>
  GET(getRequest(`/api/billing/orders/${orderId}/pay`), routeContext({ orderId }));

beforeEach(() => {
  watchLogAndReports();
  installRateLimiter();
  getSession.mockReset().mockResolvedValue(null);
  openForAthlete.mockReset().mockResolvedValue({ location: PAGE_URL });
  readLanguage
    .mockReset()
    .mockImplementation(async (orderId) => (orderId === ORDER_ID ? "uk" : null));
});

afterEach(() => {
  vi.restoreAllMocks();
});

const expectLogin = (response: Response, query: string): void => {
  const { origin, pathname, search } = whereItLeads(response);

  expect(response.status).toBe(303);
  expect([origin, pathname]).toEqual([PLATFORM, "/login"]);
  expect(decodeURIComponent(search)).toBe(query);
  expect(response.headers.get("cache-control")).toBe("no-store");
};

describe("the way to pay without a session", () => {
  it("goes to the sign-in in the language of the order", async () => {
    expectLogin(await pay(), `?callbackUrl=/athlete/checkout/${ORDER_ID}&lang=uk`);
  });

  it("goes to the sign-in without a language where the order has none to tell", async () => {
    expectLogin(await pay(OTHER_ORDER_ID), `?callbackUrl=/athlete/checkout/${OTHER_ORDER_ID}`);
  });
});

describe("the way to pay with a session", () => {
  it("goes to the page of the bank and asks for no language", async () => {
    getSession.mockResolvedValue(ATHLETE_SESSION);

    const response = await pay();

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(PAGE_URL);
    expect(readLanguage).not.toHaveBeenCalled();
  });
});
