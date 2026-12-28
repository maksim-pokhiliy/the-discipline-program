import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TEST_MERCHANT_TOKEN } from "./__fixtures__/monobank-fixtures";

const VARIABLES = ["MONOBANK_API_URL", "MONOBANK_WEBHOOK_PUBLIC_KEY", "SKIP_ENV_VALIDATION"];

const readToken = async (value: string | undefined): Promise<string | undefined> => {
  vi.stubEnv("MONOBANK_MERCHANT_TOKEN", value);

  const { monobankEnv } = await import("@repo/env/monobank");

  return monobankEnv.MONOBANK_MERCHANT_TOKEN;
};

beforeEach(() => {
  vi.resetModules();

  for (const name of VARIABLES) {
    vi.stubEnv(name, undefined);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the merchant token", () => {
  it.each([
    ["as it is", TEST_MERCHANT_TOKEN],
    ["without the spaces and the line end around it", ` ${TEST_MERCHANT_TOKEN}\r\n`],
  ])("is read %s", async (_name, value) => {
    expect(await readToken(value)).toBe(TEST_MERCHANT_TOKEN);
  });

  it.each([
    ["absent", undefined],
    ["empty", ""],
  ])("may be %s", async (_name, value) => {
    expect(await readToken(value)).toBeUndefined();
  });

  it.each([
    ["a space inside", "synthetic token"],
    ["a line end inside", "synthetic\ntoken"],
    ["a control character", "synthetic\u0007token"],
    ["a letter outside ASCII", "synthetic-токен"],
    ["nothing but spaces", "   "],
  ])("fails the import with %s and is not printed", async (_name, value) => {
    const print = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(readToken(value)).rejects.toThrow("Invalid environment variables");
    expect(JSON.stringify(print.mock.calls)).toContain("MONOBANK_MERCHANT_TOKEN");
    expect(JSON.stringify(print.mock.calls)).not.toContain("synthetic");
  });
});
