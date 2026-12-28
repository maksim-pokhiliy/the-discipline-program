import { describe, expect, it } from "vitest";

import { startPurchaseResponseSchema } from "./purchase-api.schema";

const PAGE = {
  pageUrl: "https://pay.monobank.test/synthetic-invoice-0001",
  expiresAt: new Date("2027-03-10T13:00:00.000Z"),
  alreadyPaid: [],
};
const GRANTED = { pageUrl: null, expiresAt: null, alreadyPaid: [] };

const travel = (answer: unknown): unknown => JSON.parse(JSON.stringify(answer));

describe("the answer of a started purchase", () => {
  it.each([
    ["a page", PAGE],
    ["a product granted at once", GRANTED],
  ])("is accepted for %s and survives its travel as JSON", (_name, answer) => {
    expect(startPurchaseResponseSchema.parse(answer)).toEqual(answer);
    expect(startPurchaseResponseSchema.parse(travel(answer))).toEqual(answer);
  });

  it.each([
    ["a page without its end", { ...PAGE, expiresAt: null }],
    ["an end without its page", { ...PAGE, pageUrl: null }],
    ["neither key", { alreadyPaid: [] }],
  ])("is refused with %s", (_name, answer) => {
    expect(startPurchaseResponseSchema.safeParse(answer).success).toBe(false);
    expect(startPurchaseResponseSchema.safeParse(travel(answer)).success).toBe(false);
  });
});
