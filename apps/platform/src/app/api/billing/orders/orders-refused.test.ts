import type * as NextServer from "next/server";
import { type NextAuthOptions } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setRateLimiter } from "@repo/api-routes";
import { NotFoundError } from "@repo/errors";

import {
  ATHLETE_SESSION,
  getRequest,
  installRateLimiter,
  routeContext,
} from "@app/test/athlete-route";
import {
  ORDERS_PATH,
  postFrom,
  SECRET,
  SITE,
  watchLogAndReports,
  whereItLeads,
} from "@app/test/order-routes";

const { baseEnv, openForAthlete, readStatus, scheduled } = vi.hoisted(() => ({
  baseEnv: {
    NODE_ENV: "test",
    NEXT_PUBLIC_MARKETING_URL: "https://site.example.test",
    NEXT_PUBLIC_PLATFORM_URL: "https://platform.example.test",
    NEXT_PUBLIC_APP_URL: "https://platform.example.test",
  },
  openForAthlete: vi.fn<() => Promise<unknown>>(),
  readStatus: vi.fn<() => Promise<unknown>>(),
  scheduled: vi.fn<(task: () => unknown) => void>(),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServer>()),
  after: scheduled,
}));
vi.mock("@repo/env/base", () => ({ baseEnv }));
vi.mock("next-auth/next", () => ({ getServerSession: async () => ATHLETE_SESSION }));
vi.mock("@app/lib/server/auth", async () => {
  const { createAuthWrappers } = await import("@repo/api-routes/auth");
  const authOptions: NextAuthOptions = { providers: [] };

  return { authOptions, ...createAuthWrappers(authOptions) };
});
vi.mock("@repo/api-server/billing", () => ({
  billingOrderApi: { openForAthlete, readStatus, askBank: vi.fn() },
  billingEmailApi: { sendSoon: vi.fn() },
}));

import { GET } from "./[orderId]/pay/route";
import { POST } from "./status/route";

beforeEach(() => {
  watchLogAndReports();
  installRateLimiter();
  scheduled.mockReset();
  openForAthlete.mockReset();
  readStatus.mockReset();
});

describe("a request that is refused before billing has worked", () => {
  it("leads an athlete who asks too often to the dialog of the site", async () => {
    setRateLimiter({
      check: async (_key, limit) => ({
        allowed: false,
        limit,
        remaining: 0,
        resetAt: Date.now() + 1_000,
      }),
    });

    const response = await GET(
      getRequest("/api/billing/orders/order-1/pay"),
      routeContext({ orderId: "order-1" }),
    );

    expect(response.status).toBe(303);
    expect(whereItLeads(response).href).toBe(`${SITE}/storefront?purchase=PAYMENTS_DOWN`);
    expect(openForAthlete).not.toHaveBeenCalled();
  });

  it("asks the bank nothing for a secret that no order has", async () => {
    readStatus.mockRejectedValue(new NotFoundError("Order not found"));

    const response = await postFrom(POST, `${ORDERS_PATH}/status`, { secret: SECRET });

    expect(response.status).toBe(404);
    expect(scheduled).not.toHaveBeenCalled();
  });
});
