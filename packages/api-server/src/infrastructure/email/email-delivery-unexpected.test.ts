import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY_NO_HEADER_CAN_HOLD = "синтетичний-ключ";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("SKIP_ENV_VALIDATION", undefined);
  vi.stubEnv("RESEND_API_KEY", KEY_NO_HEADER_CAN_HOLD);
  vi.stubEnv("EMAIL_FROM", "noreply@example.test");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a delivery that breaks before it reaches Resend", () => {
  it("is FAILED without a status and does not throw", async () => {
    const { deliverEmail } = await import("./email-delivery");

    expect(
      await deliverEmail({
        to: { email: "athlete@example.test" },
        email: { subject: "Renewed: Strength Block", html: "<p>paid</p>", text: "paid" },
        idempotencyKey: "renewed:purchase-1",
      }),
    ).toEqual({ kind: "FAILED", status: null, code: "unexpected_error" });
  });
});
