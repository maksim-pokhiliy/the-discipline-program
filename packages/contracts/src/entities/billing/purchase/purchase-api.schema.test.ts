import { describe, expect, it } from "vitest";

import { startPurchaseRequestSchema, startPurchaseResponseSchema } from "./purchase-api.schema";

const PRICE_ID = "clz00000000000000000prc1";

const REQUEST = { priceId: PRICE_ID, autoRenew: true };

const RESPONSE = {
  pageUrl: "https://pay.monobank.test/synthetic-invoice-0001",
  expiresAt: new Date("2027-03-10T13:00:00.000Z"),
  alreadyPaid: [
    {
      planId: "clz00000000000000000pln1",
      planName: "Strength",
      subscriptionId: "clz00000000000000000sub1",
      productId: "clz00000000000000000prd1",
      productTitle: "Everything",
    },
  ],
};

const REFUSED_REQUESTS: [name: string, body: Record<string, unknown>][] = [
  ["no price", { autoRenew: true }],
  ["no form", { priceId: PRICE_ID }],
  ["a price id that is not a cuid", { ...REQUEST, priceId: "not-a-cuid" }],
  ["the form as text", { ...REQUEST, autoRenew: "true" }],
];

const FOREIGN_TERMS: [field: string, value: unknown][] = [
  ["amountCents", 1],
  ["currency", "UAH"],
  ["periodCount", 1],
  ["periodUnit", "MONTH"],
  ["productId", "clz00000000000000000prd1"],
  ["userId", "clz00000000000000000usr1"],
];

describe("startPurchaseRequestSchema", () => {
  it.each([true, false])("parses a price and the form %s", (autoRenew) => {
    expect(startPurchaseRequestSchema.parse({ priceId: PRICE_ID, autoRenew })).toEqual({
      priceId: PRICE_ID,
      autoRenew,
    });
  });

  it.each(REFUSED_REQUESTS)("refuses a request with %s", (_name, body) => {
    expect(startPurchaseRequestSchema.safeParse(body).success).toBe(false);
  });

  it.each(FOREIGN_TERMS)("refuses a request that also names %s", (field, value) => {
    expect(startPurchaseRequestSchema.safeParse({ ...REQUEST, [field]: value }).success).toBe(
      false,
    );
  });
});

describe("startPurchaseResponseSchema", () => {
  it("gives back the dates of an answer that travelled as JSON", () => {
    const travelled: unknown = JSON.parse(JSON.stringify(RESPONSE));

    expect(startPurchaseResponseSchema.parse(travelled)).toEqual(RESPONSE);
  });
});
