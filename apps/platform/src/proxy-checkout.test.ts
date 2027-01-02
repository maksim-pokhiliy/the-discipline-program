import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Auth from "@repo/auth";
import { UserRole } from "@repo/contracts/iam/auth";

const { getToken } = vi.hoisted(() => ({ getToken: vi.fn<() => Promise<unknown>>() }));

vi.mock("@repo/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof Auth>()),
  getToken,
  hasSessionCookie: () => true,
}));

import { proxy } from "./proxy";

const ORIGIN = "https://platform.example.test";
const CHECKOUT = "/athlete/checkout/clz00000000000000000ord1";

const goToCheckoutAs = async (role: UserRole | null) => {
  getToken.mockResolvedValue(role === null ? null : { role });

  const response = await proxy(new NextRequest(`${ORIGIN}${CHECKOUT}`));
  const location = response.headers.get("location");

  return location === null ? null : new URL(location, ORIGIN);
};

beforeEach(() => {
  getToken.mockReset();
});

describe("the checkout of an order behind the proxy", () => {
  it("leads who is signed out to the login with the way back", async () => {
    const place = await goToCheckoutAs(null);

    expect(place?.pathname).toBe("/login");
    expect([...(place?.searchParams ?? [])]).toEqual([["callbackUrl", CHECKOUT]]);
  });

  it("lets an athlete through", async () => {
    expect(await goToCheckoutAs(UserRole.ATHLETE)).toBeNull();
  });

  it.each([
    [UserRole.COACH, "/coach"],
    [UserRole.HEAD_COACH, "/coach"],
    [UserRole.ADMIN, "/login"],
  ])("leads the role %s to %s", async (role, home) => {
    expect((await goToCheckoutAs(role))?.pathname).toBe(home);
  });
});
