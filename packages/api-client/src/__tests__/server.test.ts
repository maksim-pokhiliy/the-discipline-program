import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createNextServerClient } from "../server";

const { cookies } = vi.hoisted(() => ({ cookies: vi.fn<() => Promise<NextRequest["cookies"]>>() }));

vi.mock("next/headers", () => ({ cookies }));
vi.mock("@repo/auth", () => ({ AUTH_ROUTES: { LOGIN: "/login" } }));
vi.mock("@repo/env/base", () => ({ baseEnv: { NEXT_PUBLIC_APP_URL: "https://site.test" } }));

const visitWith = (cookie: string): void => {
  cookies.mockResolvedValue(
    new NextRequest("https://site.test/uk", { headers: { cookie } }).cookies,
  );
};

describe("the client a site's server uses for its own routes", () => {
  const sent: Request[] = [];

  beforeEach(() => {
    sent.length = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      sent.push(new Request(input, init));

      return Response.json({ ok: true });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends the cookies of the visitor with the request", async () => {
    visitWith("tdp-preview=uk.1798900000.mark; theme=dark");

    await createNextServerClient().request("/api/public/pages/home");

    expect(sent.map(({ url }) => url)).toEqual(["https://site.test/api/public/pages/home"]);
    expect(sent[0]?.headers.get("cookie")).toBe("tdp-preview=uk.1798900000.mark; theme=dark");
  });

  it("sends to each visitor's request the cookies of that visitor alone", async () => {
    const client = createNextServerClient();

    visitWith("tdp-preview=uk.1798900000.mark");
    await client.request("/api/public/pages/home");
    visitWith("theme=dark");
    await client.request("/api/public/pages/home");

    expect(sent.map(({ headers }) => headers.get("cookie"))).toEqual([
      "tdp-preview=uk.1798900000.mark",
      "theme=dark",
    ]);
  });
});
