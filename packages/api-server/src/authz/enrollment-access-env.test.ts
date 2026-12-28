import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CLEARED_ENV_NAMES = [
  "BILLING_ENCRYPTION_KEY",
  "MONOBANK_API_URL",
  "MONOBANK_MERCHANT_TOKEN",
  "MONOBANK_WEBHOOK_PUBLIC_KEY",
  "SKIP_ENV_VALIDATION",
];

describe("the LMS barrel without the billing environment", () => {
  beforeEach(() => {
    for (const name of CLEARED_ENV_NAMES) {
      vi.stubEnv(name, undefined);
    }

    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("loads, while the card-token cipher asks for its key", async () => {
    await expect(import("../endpoints/billing/card-token-cipher")).resolves.toHaveProperty(
      "requireCardTokenKey",
    );

    const { requireCardTokenKey } = await import("../endpoints/billing/card-token-cipher");

    expect(requireCardTokenKey).toThrow(expect.objectContaining({ code: "PAYMENTS_UNAVAILABLE" }));
    await expect(import("../endpoints/lms")).resolves.toHaveProperty("lmsPlanTimetableApi");
  });
});
