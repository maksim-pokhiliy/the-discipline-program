import { describe, expect, it, vi } from "vitest";

import { POST } from "./route";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/api-server/cms", () => ({}));

const ONE_SLASH = /^\/(?![/\\])/;

const exitTo = async (to: string): Promise<string | null> => {
  const response = await POST(
    new Request(`https://site.test/api/preview/exit?${new URLSearchParams({ to })}`, {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin" },
    }),
    { params: Promise.resolve({}) },
  );

  return response.headers.get("location");
};

describe("the exit from a preview with an address inside another address", () => {
  it.each([
    "blob:https://site.invalid/x",
    "blob:https://site.invalid//evil.test/x",
    "blob:https://site.invalid/about?x=1",
  ])("leads to the home page for %s", async (to) => {
    await expect(exitTo(to)).resolves.toBe("/");
  });
});

describe("the exit from a preview, whatever address it is given", () => {
  it.each([
    "/about?x=1",
    "about",
    "?x=1",
    "https://site.invalid/x",
    "https://site.invalid//evil.test/x",
    "https://evil.test/x",
    "///evil.test/x",
    "/\\/evil.test/x",
    "/%2F/evil.test/x",
    "blob:https://site.invalid/x",
    "blob:https://evil.test/x",
    "blob:/x",
    "filesystem:https://site.invalid/x",
    "data:text/html,x",
    "https://",
  ])("stays on the site for %s", async (to) => {
    await expect(exitTo(to)).resolves.toMatch(ONE_SLASH);
  });
});
