import { type NextAuthOptions } from "next-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";
import { InternalServerError, NotFoundError, ServiceUnavailableError } from "@repo/errors";

import {
  ATHLETE_ID,
  ATHLETE_SESSION,
  getRequest,
  installRateLimiter,
  routeContext,
  sessionOf,
} from "@app/test/athlete-route";
import { PLATFORM, SITE, watchLogAndReports, whereItLeads } from "@app/test/order-routes";

const { baseEnv, getSession, openForAthlete, readLanguage, sendSoon } = vi.hoisted(() => ({
  baseEnv: {
    NODE_ENV: "test",
    NEXT_PUBLIC_MARKETING_URL: "https://site.example.test",
    NEXT_PUBLIC_PLATFORM_URL: "https://platform.example.test",
    NEXT_PUBLIC_APP_URL: "https://platform.example.test",
  },
  getSession: vi.fn<() => Promise<unknown>>(),
  openForAthlete: vi.fn<(orderId: string, userId: string) => Promise<{ location: string }>>(),
  readLanguage: vi.fn<(orderId: string) => Promise<string | null>>(),
  sendSoon: vi.fn<() => Promise<unknown>>(),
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
  billingEmailApi: { sendSoon },
}));

import { GET } from "./route";

const ORDER_ID = "clz00000000000000000ord1";
const PAGE_URL = "https://pay.monobank.test/synthetic-invoice-0001";

const pay = async (): Promise<Response> =>
  GET(getRequest(`/api/billing/orders/${ORDER_ID}/pay`), routeContext({ orderId: ORDER_ID }));

beforeEach(() => {
  watchLogAndReports();
  installRateLimiter();
  getSession.mockReset().mockResolvedValue(ATHLETE_SESSION);
  openForAthlete.mockReset().mockResolvedValue({ location: PAGE_URL });
  readLanguage.mockReset().mockResolvedValue("en");
  sendSoon.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const expectLed = (response: Response): void => {
  expect(response.status).toBe(303);
  expect(response.headers.get("cache-control")).toBe("no-store");
};

describe("GET /api/billing/orders/<id>/pay", () => {
  it.each([
    ["the page of the bank", PAGE_URL],
    [
      "the dialog of the site",
      `${SITE}/storefront?program=strength-base&purchase=ALREADY_YOURS&renew=0&lang=uk`,
    ],
  ])("leads an athlete to where his order leads: %s", async (_name, location) => {
    openForAthlete.mockResolvedValue({ location });

    const response = await pay();

    expectLed(response);
    expect(response.headers.get("location")).toBe(location);
    expect(openForAthlete).toHaveBeenCalledExactlyOnceWith(ORDER_ID, ATHLETE_ID);
  });

  it("leads who is signed out to the login, and from there back to the checkout", async () => {
    getSession.mockResolvedValue(null);

    const response = await pay();
    const { origin, pathname, searchParams } = whereItLeads(response);

    expectLed(response);
    expect([origin, pathname]).toEqual([PLATFORM, "/login"]);
    expect([...searchParams]).toEqual([
      ["callbackUrl", `/athlete/checkout/${ORDER_ID}`],
      ["lang", "en"],
    ]);
    expect(openForAthlete).not.toHaveBeenCalled();
  });

  it.each([UserRole.COACH, UserRole.HEAD_COACH, UserRole.ADMIN])(
    "leads the role %s home and opens nothing",
    async (role) => {
      getSession.mockResolvedValue(sessionOf(role));

      const response = await pay();

      expectLed(response);
      expect(whereItLeads(response).href).toBe(`${PLATFORM}/`);
      expect(openForAthlete).not.toHaveBeenCalled();
    },
  );

  it.each<[string, Error]>([
    ["an unforeseen one", new Error("synthetic failure")],
    ["one of the server", new InternalServerError("synthetic failure")],
    ["a busy lock", new ServiceUnavailableError("synthetic failure")],
  ])(
    "leads to the dialog of the site when the way fails, and shows no JSON: %s",
    async (_name, error) => {
      openForAthlete.mockRejectedValue(error);

      const response = await pay();
      const { origin, pathname, searchParams } = whereItLeads(response);

      expectLed(response);
      expect([origin, pathname]).toEqual([SITE, "/storefront"]);
      expect(searchParams.get("purchase")).toBe("PAYMENTS_DOWN");
      expect(response.headers.get("content-type") ?? "").not.toContain("json");
      expect(await response.text()).not.toContain("synthetic failure");
    },
  );

  it("shows no JSON for a refusal it was not told how to lead", async () => {
    openForAthlete.mockRejectedValue(new NotFoundError("synthetic refusal"));

    const response = await pay();

    expectLed(response);
    expect([whereItLeads(response).origin, whereItLeads(response).pathname]).toEqual([
      SITE,
      "/storefront",
    ]);
    expect(response.headers.get("content-type") ?? "").not.toContain("json");
  });

  it("leads to an address when the session cannot be read", async () => {
    getSession.mockRejectedValue(new Error("synthetic failure"));

    const response = await pay();

    expectLed(response);
    expect(response.headers.get("content-type") ?? "").not.toContain("json");
    expect(openForAthlete).not.toHaveBeenCalled();
  });
});
