import { describe, expect, it } from "vitest";

import { makeChargeInput } from "../infrastructure/payment/__fixtures__/monobank-fixtures";

import { createFakePayment } from "./fake-payment";

describe("the fake Monobank of a purchase test", () => {
  it("fails the flow that charges a card and takes no money", async () => {
    const payment = createFakePayment();

    await expect(payment.port.chargeStoredCard(makeChargeInput())).rejects.toThrow(
      "a purchase must not call chargeStoredCard",
    );
    expect(payment.invoices).toEqual([]);
  });
});
