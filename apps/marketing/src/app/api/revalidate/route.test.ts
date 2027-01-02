import { afterEach, describe, expect, it, vi } from "vitest";

import { GET } from "./route";

const { revalidatePath } = vi.hoisted(() => ({
  revalidatePath: vi.fn<(path: string, type?: "layout" | "page") => void>(),
}));

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/cache", () => ({ revalidatePath }));

const SECRET = "test-revalidation-secret";

const AUTHORIZED = { authorization: `Bearer ${SECRET}` };

const get = (
  query: Record<string, string>,
  headers: Record<string, string> = AUTHORIZED,
): Promise<Response> =>
  GET(
    new Request(`https://site.test/api/revalidate?${new URLSearchParams(query).toString()}`, {
      headers,
    }),
    { params: Promise.resolve({}) },
  );

afterEach(() => {
  vi.clearAllMocks();
});

describe("revalidation GET", () => {
  it.each(["/about", "/uk/about"])("refreshes the one address %s", async (path) => {
    const response = await get({ path });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ revalidated: true, path });
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith(path, undefined);
  });

  it("refreshes everything under an address for the type layout", async () => {
    expect((await get({ path: "/", type: "layout" })).status).toBe(200);
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith("/", "layout");
  });

  it.each([{}, { authorization: "Bearer wrong" }])(
    "answers 401 without the right secret: %j",
    async (headers: Record<string, string>) => {
      expect((await get({ path: "/about" }, headers)).status).toBe(401);
      expect(revalidatePath).not.toHaveBeenCalled();
    },
  );

  it.each([{}, { path: "about" }])(
    "answers 400 for a missing or relative address: %j",
    async (query: Record<string, string>) => {
      expect((await get(query)).status).toBe(400);
      expect(revalidatePath).not.toHaveBeenCalled();
    },
  );
});
