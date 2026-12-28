import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY_NAME = "BILLING_ENCRYPTION_KEY";
const SKIP_NAME = "SKIP_ENV_VALIDATION";
const UNAVAILABLE = { code: "PAYMENTS_UNAVAILABLE", statusCode: 503 };
const MONOBANK_NAMES = [
  "MONOBANK_API_URL",
  "MONOBANK_MERCHANT_TOKEN",
  "MONOBANK_WEBHOOK_PUBLIC_KEY",
];

const VALIDATION: [name: string, skip: string | undefined][] = [
  ["with the environment check", undefined],
  ["without the environment check", "1"],
];

beforeEach(() => {
  for (const name of MONOBANK_NAMES) {
    vi.stubEnv(name, undefined);
  }

  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("a server without the card-token key", () => {
  it.each(VALIDATION)(
    "loads the cipher and refuses its use as unavailable %s",
    async (_n, skip) => {
      vi.stubEnv(KEY_NAME, undefined);
      vi.stubEnv(SKIP_NAME, skip);

      await expect(import("./card-token-cipher")).resolves.toHaveProperty("requireCardTokenKey");

      const { requireCardTokenKey } = await import("./card-token-cipher");

      expect(requireCardTokenKey).toThrow(expect.objectContaining(UNAVAILABLE));
    },
  );

  it.each(VALIDATION)("loads the billing entry point %s", async (_n, skip) => {
    vi.stubEnv(KEY_NAME, undefined);
    vi.stubEnv(SKIP_NAME, skip);

    await expect(import("./index")).resolves.toMatchObject({
      billingPurchaseApi: { start: expect.any(Function) },
      billingSubscriptionApi: { list: expect.any(Function), cancel: expect.any(Function) },
      billingWebhookApi: { receive: expect.any(Function) },
    });
  });
});

describe("a server with a card-token key", () => {
  it("lets the key's check pass", async () => {
    const { requireCardTokenKey } = await import("./card-token-cipher");

    expect(requireCardTokenKey).not.toThrow();
  });

  it("does not start with a key of a wrong length", async () => {
    vi.stubEnv(KEY_NAME, "A".repeat(43));
    vi.stubEnv(SKIP_NAME, undefined);

    await expect(import("./card-token-cipher")).rejects.toThrow("Invalid environment variables");
  });
});
