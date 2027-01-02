import { type NextAuthOptions } from "next-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installRateLimiter, postRequest, routeContext } from "@app/test/athlete-route";
import { watchLogAndReports } from "@app/test/order-routes";

const { askForPassword } = vi.hoisted(() => ({
  askForPassword: vi.fn<(email: string, language?: string) => Promise<void>>(),
}));

vi.mock("@app/lib/server/auth", async () => {
  const { createAuthWrappers } = await import("@repo/api-routes/auth");
  const authOptions: NextAuthOptions = { providers: [] };

  return { authOptions, ...createAuthWrappers(authOptions) };
});
vi.mock("@repo/api-server/iam", () => ({ iamPasswordResetApi: { request: askForPassword } }));

import { POST } from "./route";

const EMAIL = "buyer@example.test";

const ask = async (body: Record<string, unknown>): Promise<Response> =>
  POST(postRequest("/api/auth/password-reset/request", body), routeContext());

beforeEach(() => {
  watchLogAndReports();
  installRateLimiter();
  askForPassword.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a request of a new password", () => {
  it("hands on the language of the page it was asked from", async () => {
    const response = await ask({ email: EMAIL, language: "uk" });

    expect(askForPassword.mock.calls).toEqual([[EMAIL, "uk"]]);
    expect(response.status).toBe(200);
  });

  it.each([
    ["no language", {}],
    ["a language", { language: "uk" }],
    ["a malformed one", { language: "en-GB" }],
    ["one that is no text", { language: 7 }],
  ])("is answered the same with %s", async (_name, language) => {
    const response = await ask({ email: EMAIL, ...language });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(askForPassword).toHaveBeenCalledOnce();
    expect(askForPassword.mock.calls[0]?.[0]).toBe(EMAIL);
  });

  it("hands on no language when the one it names is malformed", async () => {
    await ask({ email: EMAIL, language: "en-GB" });

    expect(askForPassword.mock.calls[0]?.[1]).toBeUndefined();
  });

  it("is refused for a malformed address, whatever the language", async () => {
    const response = await ask({ email: "not-an-address", language: "uk" });

    expect(response.status).toBe(400);
    expect(askForPassword).not.toHaveBeenCalled();
  });
});
