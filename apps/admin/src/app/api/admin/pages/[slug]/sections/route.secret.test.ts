import { inspect } from "node:util";

import type * as NextServer from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type AuthenticatedHandler, type RouteHandler } from "@repo/api-routes/types";
import { logger } from "@repo/shared";

import { watchLog } from "@app/test/watch-log";

const { baseEnv, tasks } = vi.hoisted(() => {
  const env: { NEXT_PUBLIC_MARKETING_URL: string; REVALIDATE_SECRET?: string | undefined } = {
    NEXT_PUBLIC_MARKETING_URL: "https://site.example.test",
  };
  const scheduled: (() => Promise<void>)[] = [];

  return { baseEnv: env, tasks: scheduled };
});

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServer>()),
  after: (task: () => Promise<void>): void => {
    tasks.push(task);
  },
}));
vi.mock("@app/lib/server/auth", () => ({
  withAdminAuth:
    (handler: AuthenticatedHandler): RouteHandler =>
    (request, context) =>
      handler(request, context, "admin-1"),
}));
vi.mock("@app/lib/server/cms-pages-admin-api", () => ({
  cmsPagesAdminApi: { updateSection: async () => undefined },
}));
vi.mock("@repo/env/base", () => ({ baseEnv }));

import { PATCH } from "./route";

const SECRET = "synthetic-shared-secret-0123456789";
const TARGET = { path: "/uk/about" };

const saveSection = async (): Promise<void> => {
  const response = await PATCH(
    new Request("https://admin.example.com/api/admin/pages/about/sections", {
      method: "PATCH",
      body: JSON.stringify({ section: "about:seo", data: { title: "T" }, locale: "uk" }),
    }),
    { params: Promise.resolve({ slug: "about" }) },
  );

  expect(response.status).toBe(204);
  await Promise.all(tasks.map((task) => task()));
};

const askedAddresses = (): string[] =>
  vi.mocked(globalThis.fetch).mock.calls.map(([input]) => String(input));

let readLog: () => string;

beforeEach(() => {
  tasks.length = 0;
  baseEnv.REVALIDATE_SECRET = SECRET;
  readLog = watchLog();
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the request that refreshes the site after a save", () => {
  it("carries the secret as a bearer and not in the address", async () => {
    await saveSection();

    const [[, init] = []] = vi.mocked(globalThis.fetch).mock.calls;

    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${SECRET}`);
    expect(askedAddresses()).toEqual([
      "https://site.example.test/api/revalidate?path=%2Fuk%2Fabout",
    ]);
    expect(init?.method ?? "GET").toBe("GET");
    expect(init?.cache).toBe("no-store");
  });

  it("is not sent while no secret is set, and the log says so", async () => {
    baseEnv.REVALIDATE_SECRET = undefined;

    await saveSection();

    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      "marketing revalidation skipped: REVALIDATE_SECRET not set",
      TARGET,
    );
  });
});

describe("the log of a refresh that failed", () => {
  it("names the target and the kind of the failure, and repeats nothing of its text", async () => {
    vi.mocked(globalThis.fetch).mockRejectedValue(
      new TypeError(`fetch failed for Bearer ${SECRET}`),
    );

    await saveSection();

    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      expect.objectContaining(TARGET),
    );
    expect(readLog()).toContain("TypeError");
    expect(readLog()).not.toContain("fetch failed for");
    expect(readLog()).not.toContain(SECRET);
    expect(askedAddresses().join(" ")).not.toContain(SECRET);
  });

  it("does not hold a secret that is no value of a header", async () => {
    const broken = "synthetic-first-half\nsynthetic-second-half";

    baseEnv.REVALIDATE_SECRET = broken;
    vi.mocked(globalThis.fetch).mockImplementation(async (_input, init) => {
      new Headers(init?.headers);

      return new Response(null, { status: 200 });
    });

    await saveSection();

    const told = `${readLog()} ${inspect(askedAddresses())}`;

    expect(logger.error).toHaveBeenCalledOnce();
    expect(readLog()).toContain("TypeError");
    expect(told).not.toContain("synthetic-first-half");
    expect(told).not.toContain("synthetic-second-half");
  });

  it("does not hold the secret the site has refused", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(
      Response.json({ error: { code: "UNAUTHORIZED" } }, { status: 401 }),
    );

    await saveSection();

    expect(askedAddresses().join(" ")).not.toContain(SECRET);
    expect(readLog()).not.toContain(SECRET);
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      expect.objectContaining({ ...TARGET, status: 401 }),
    );
  });
});
