import { beforeEach, describe, expect, it, vi } from "vitest";

import { installIdempotencyStore, installRateLimiter } from "@app/test/athlete-route";
import { NAME, ORDERS_PATH, postFrom, START_BODY } from "@app/test/order-routes";

const { baseEnv, start } = vi.hoisted(() => ({
  baseEnv: {
    NODE_ENV: "test",
    NEXT_PUBLIC_MARKETING_URL: "https://site.example.test",
    NEXT_PUBLIC_PLATFORM_URL: "https://platform.example.test",
    NEXT_PUBLIC_APP_URL: "https://platform.example.test",
  },
  start: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("@repo/env/base", () => ({ baseEnv }));
vi.mock("@repo/api-server/billing", () => ({
  billingOrderApi: { start },
  billingEmailApi: { sendSoon: async () => undefined },
}));

import { POST } from "./route";

beforeEach(() => {
  installRateLimiter();
  installIdempotencyStore();
  start.mockReset().mockResolvedValue({ outcome: "WRITE_TO_US" });
});

const startWith = (overrides: Record<string, unknown>): Promise<Response> =>
  postFrom(POST, ORDERS_PATH, { ...START_BODY, ...overrides });

describe("a start with a name or a price that the database cannot keep or nobody can read", () => {
  it.each([
    ["a NUL in the name", "name", `${NAME}\u0000x`],
    ["a line break in the name", "name", `${NAME}\nx`],
    ["a lone surrogate in the name", "name", `${NAME}\uD83Dx`],
    ["a name that is read backwards", "name", `\u202E${NAME}`],
    ["a name of dots", "name", "..."],
    ["a NUL in the price", "priceId", `${START_BODY.priceId}\u0000`],
    ["a lone surrogate in the price", "priceId", `${START_BODY.priceId}\uD83D`],
    ["a price in capital letters", "priceId", START_BODY.priceId.toUpperCase()],
  ])("is 400 and never reaches billing: %s", async (_name, field, value) => {
    const response = await startWith({ [field]: value });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR", issues: [{ path: field }] },
    });
    expect(start).not.toHaveBeenCalled();
  });

  it("goes on when the name holds a joiner", async () => {
    const name = "Anna \u{1F469}\u200D\u{1F680}";

    expect((await startWith({ name })).status).toBe(200);
    expect(start).toHaveBeenCalledExactlyOnceWith({ ...START_BODY, name });
  });
});
