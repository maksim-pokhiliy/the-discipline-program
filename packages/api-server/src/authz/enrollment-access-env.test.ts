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

  it("loads, while the card-token cipher refuses to load", async () => {
    await expect(import("../endpoints/billing/card-token-cipher")).rejects.toThrow(
      "Invalid environment variables",
    );
    await expect(import("../endpoints/lms")).resolves.toHaveProperty("lmsPlanTimetableApi");
  });
});
