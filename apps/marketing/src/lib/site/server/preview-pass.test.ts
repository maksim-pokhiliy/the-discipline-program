import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readPreviewedCode } from "@app/lib/site/server";
import { clearCookies, setCookie } from "@app/test/cookies";
import {
  NEVER_SIGNED,
  openPreviewOf,
  PASS_PURPOSE,
  PREVIEW_COOKIE,
  signProof,
  WRONG_PASSES,
} from "@app/test/preview";

const { baseEnv } = vi.hoisted(() => {
  const env: { [name: string]: string | undefined; REVALIDATE_SECRET?: string | undefined } = {
    NEXT_PUBLIC_APP_URL: "https://site.test",
    NEXT_PUBLIC_MARKETING_URL: "https://site.test",
  };

  return { baseEnv: env };
});

vi.mock("@repo/env/base", () => ({ baseEnv }));
vi.mock("@repo/api-server/cms", () => ({}));

const SECRET = "test-revalidation-secret";
const NOW = new Date("2027-01-02T10:00:00.000Z");
const MINUTE_MS = 60_000;

beforeEach(() => {
  clearCookies();
  baseEnv.REVALIDATE_SECRET = SECRET;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the language a browser previews", () => {
  it("is the one its pass was made for, until the second the pass ends", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    setCookie(PREVIEW_COOKIE, signProof({ purpose: PASS_PURPOSE, msLeft: MINUTE_MS }));

    await expect(readPreviewedCode()).resolves.toBe("uk");

    vi.setSystemTime(NOW.getTime() + MINUTE_MS - 1);

    await expect(readPreviewedCode()).resolves.toBe("uk");

    vi.setSystemTime(NOW.getTime() + MINUTE_MS);

    await expect(readPreviewedCode()).resolves.toBeNull();
  });

  it("is none without the cookie", async () => {
    setCookie("another-cookie", "uk");

    await expect(readPreviewedCode()).resolves.toBeNull();
  });

  it.each([["an empty text", () => ""], ...NEVER_SIGNED, ...WRONG_PASSES])(
    "is none when the cookie holds %s",
    async (_name, make) => {
      setCookie(PREVIEW_COOKIE, make());

      await expect(readPreviewedCode()).resolves.toBeNull();
    },
  );

  it.each([
    ["no secret is set", undefined],
    ["the secret is empty", ""],
  ])("is none while %s", async (_name, secret) => {
    openPreviewOf("uk");
    baseEnv.REVALIDATE_SECRET = secret;

    await expect(readPreviewedCode()).resolves.toBeNull();
  });
});
