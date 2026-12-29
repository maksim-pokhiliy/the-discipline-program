import { describe, expect, it } from "vitest";

import { retryChargeResponseSchema } from "./retry-charge.schema";

const CONFIRM = {
  outcome: "CONFIRM",
  pageUrl: "https://pay.monobank.test/synthetic-confirmation",
  expiresAt: new Date("2027-03-10T13:00:00.000Z"),
};

describe("retryChargeResponseSchema", () => {
  it.each([
    ["paid", { outcome: "PAID" }],
    ["declined", { outcome: "DECLINED" }],
    ["to be confirmed", CONFIRM],
    ["in progress", { outcome: "IN_PROGRESS" }],
  ])("gives back an answer that is %s and travelled as JSON", (_name, answer) => {
    const travelled: unknown = JSON.parse(JSON.stringify(answer));

    expect(retryChargeResponseSchema.parse(travelled)).toEqual(answer);
  });

  it.each([
    ["without the address of the page", { ...CONFIRM, pageUrl: undefined }],
    ["with an address that is no url", { ...CONFIRM, pageUrl: "synthetic-confirmation" }],
    ["without the end of the page", { ...CONFIRM, expiresAt: undefined }],
    ["with no end of the page", { ...CONFIRM, expiresAt: null }],
  ])("refuses a confirmation %s", (_name, answer) => {
    expect(retryChargeResponseSchema.safeParse(answer).success).toBe(false);
  });

  it("drops the address of a page from an answer that needs no confirmation", () => {
    expect(retryChargeResponseSchema.parse({ ...CONFIRM, outcome: "PAID" })).toEqual({
      outcome: "PAID",
    });
  });
});
