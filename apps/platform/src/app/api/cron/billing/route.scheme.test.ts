import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { routeContext } from "@app/test/athlete-route";

const { run, SECRET } = vi.hoisted(() => ({
  run: vi.fn<() => Promise<unknown>>(),
  SECRET: "synthetic-cron-secret-0123456789",
}));

vi.mock("@repo/api-server/billing", () => ({ billingRunApi: { run } }));
vi.mock("@repo/env/base", () => ({ baseEnv: { CRON_SECRET: SECRET } }));

import { GET } from "./route";

const call = (authorization: string): Promise<Response> =>
  GET(
    new Request("https://platform.example.test/api/cron/billing", { headers: { authorization } }),
    routeContext(),
  );

beforeEach(() => {
  run.mockReset().mockResolvedValue({});
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the scheme of the secret of the billing job", () => {
  it.each(["Digest ", "Bearer:", "0000000"])(
    "is a bearer and not another prefix of its length: %s",
    async (prefix) => {
      expect(prefix).toHaveLength("Bearer ".length);
      expect((await call(`${prefix}${SECRET}`)).status).toBe(401);
      expect(run).not.toHaveBeenCalled();
    },
  );

  it("is accepted as a bearer", async () => {
    expect((await call(`Bearer ${SECRET}`)).status).toBe(200);
    expect(run).toHaveBeenCalledOnce();
  });
});
