import { beforeEach, describe, expect, it, vi } from "vitest";

import { routeContext } from "@app/test/athlete-route";
import { PLATFORM, whereItLeads } from "@app/test/order-routes";

const { openForAthlete } = vi.hoisted(() => ({
  openForAthlete: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("@repo/env/base", () => ({
  baseEnv: {
    NODE_ENV: "test",
    NEXT_PUBLIC_MARKETING_URL: "https://site.example.test",
    NEXT_PUBLIC_PLATFORM_URL: "https://platform.example.test",
    NEXT_PUBLIC_APP_URL: "https://platform.example.test",
  },
}));
vi.mock("@repo/api-server/billing", () => ({ billingOrderApi: { openForAthlete } }));

import { GET } from "./route";

const ORDER_ID = "clz00000000000000000ord1";

const open = async (headers: Record<string, string> = {}): Promise<Response> =>
  GET(
    new Request(`${PLATFORM}/athlete/checkout/${ORDER_ID}`, { headers }),
    routeContext({ orderId: ORDER_ID }),
  );

beforeEach(() => {
  openForAthlete.mockReset().mockRejectedValue(new Error("nothing is to be opened here"));
});

describe("GET /athlete/checkout/<id>", () => {
  it("sends a page load on to the pay route", async () => {
    const response = await open({ "sec-fetch-dest": "document" });

    expect(response.status).toBe(303);
    expect(whereItLeads(response).href).toBe(`${PLATFORM}/api/billing/orders/${ORDER_ID}/pay`);
    expect(openForAthlete).not.toHaveBeenCalled();
  });

  it.each([
    ["Next's own fetch", { rsc: "1" }],
    ["a prefetch", { "sec-purpose": "prefetch" }],
    ["a prerender", { "sec-purpose": "prefetch;prerender" }],
  ])("answers %s with nothing and leads it nowhere", async (_name, headers) => {
    const response = await open(headers);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(response.headers.has("location")).toBe(false);
    expect(openForAthlete).not.toHaveBeenCalled();
  });
});
