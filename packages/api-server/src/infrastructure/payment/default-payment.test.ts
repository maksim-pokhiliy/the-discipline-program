import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TEST_API_URL, TEST_MERCHANT_TOKEN } from "./__fixtures__/monobank-fixtures";

const VARIABLES = [
  "MONOBANK_API_URL",
  "MONOBANK_MERCHANT_TOKEN",
  "MONOBANK_WEBHOOK_PUBLIC_KEY",
  "SKIP_ENV_VALIDATION",
];

const NOT_A_KEY = "not a key";

const setEnv = (values: Record<string, string>): void => {
  for (const [name, value] of Object.entries(values)) {
    vi.stubEnv(name, value);
  }
};

const importSeam = () => import("./index");

const refusalOf = (run: () => unknown): Record<string, unknown> => {
  try {
    return { returned: run() };
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || !("statusCode" in error)) {
      throw error;
    }

    return { name: error.name, code: error.code, statusCode: error.statusCode };
  }
};

const UNAVAILABLE = {
  name: "PaymentsUnavailableError",
  code: "PAYMENTS_UNAVAILABLE",
  statusCode: 503,
};

beforeEach(() => {
  vi.resetModules();

  for (const name of VARIABLES) {
    vi.stubEnv(name, undefined);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getDefaultPayment without a configuration", () => {
  it.each([
    ["no variable at all", {}],
    ["an empty token", { MONOBANK_MERCHANT_TOKEN: "" }],
    ["no variable at all and no validation", { SKIP_ENV_VALIDATION: "1" }],
    [
      "an empty token and no validation",
      {
        SKIP_ENV_VALIDATION: "1",
        MONOBANK_MERCHANT_TOKEN: "",
        MONOBANK_API_URL: TEST_API_URL,
      },
    ],
    [
      "a token without an address and no validation",
      { SKIP_ENV_VALIDATION: "1", MONOBANK_MERCHANT_TOKEN: TEST_MERCHANT_TOKEN },
    ],
  ])("throws the typed 503 with %s", async (_name, values: Record<string, string>) => {
    setEnv(values);

    const { getDefaultPayment } = await importSeam();

    expect(refusalOf(getDefaultPayment)).toEqual(UNAVAILABLE);
  });
});

describe("getDefaultPayment with a token", () => {
  it.each([
    ["the default address", { MONOBANK_MERCHANT_TOKEN: TEST_MERCHANT_TOKEN }],
    [
      "an address and no validation",
      {
        SKIP_ENV_VALIDATION: "1",
        MONOBANK_MERCHANT_TOKEN: TEST_MERCHANT_TOKEN,
        MONOBANK_API_URL: TEST_API_URL,
      },
    ],
  ])("returns one port for every call, with %s", async (_name, values: Record<string, string>) => {
    setEnv(values);

    const { getDefaultPayment } = await importSeam();
    const payment = getDefaultPayment();

    expect(payment).toHaveProperty("createPurchase");
    expect(getDefaultPayment()).toBe(payment);
  });
});

describe("the payment seam with a malformed value", () => {
  it("does not load with an address that is not one", async () => {
    setEnv({
      MONOBANK_MERCHANT_TOKEN: TEST_MERCHANT_TOKEN,
      MONOBANK_API_URL: "not an address",
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(importSeam()).rejects.toThrow("Invalid environment variables");
  });

  it("loads with a webhook key that is not one, and throws on every call", async () => {
    setEnv({
      MONOBANK_MERCHANT_TOKEN: TEST_MERCHANT_TOKEN,
      MONOBANK_WEBHOOK_PUBLIC_KEY: NOT_A_KEY,
    });

    const { getDefaultPayment } = await importSeam();
    const malformed = {
      name: "InternalServerError",
      code: "INTERNAL_SERVER_ERROR",
      statusCode: 500,
    };

    expect(refusalOf(getDefaultPayment)).toEqual(malformed);
    expect(refusalOf(getDefaultPayment)).toEqual(malformed);
  });
});
