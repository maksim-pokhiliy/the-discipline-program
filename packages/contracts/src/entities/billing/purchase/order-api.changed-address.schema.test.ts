import { describe, expect, it } from "vitest";

import { orderStatusResponseSchema } from "./order-api.schema";

const RECEIVED = {
  state: "RECEIVED",
  locale: "uk",
  program: { productId: "cjld2cjxh0000qzrmn831i7rn", slug: "strength", title: "Strength" },
  amountCents: 150_000,
  currency: "UAH",
  access: null,
};

const parse = (account: Record<string, unknown>) =>
  orderStatusResponseSchema.safeParse({ ...RECEIVED, account });

describe("the account in the state of an order", () => {
  it.each([
    ["its address was changed", { hasPassword: false, email: null }],
    ["it has the address of the order", { hasPassword: false, email: "anna@example.com" }],
    ["it has a password", { hasPassword: true }],
  ])("is taken as it is when %s", (_name, account) => {
    expect(parse(account).data).toEqual({ ...RECEIVED, account });
  });

  it.each([
    ["no password and no word about the address", { hasPassword: false }],
    ["a password and an address", { hasPassword: true, email: "anna@example.com" }],
    ["a password and an address that is null", { hasPassword: true, email: null }],
  ])("is refused with %s", (_name, account) => {
    expect(parse(account).success).toBe(false);
  });
});
