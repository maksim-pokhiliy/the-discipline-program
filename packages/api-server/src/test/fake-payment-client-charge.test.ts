import { describe, expect, it } from "vitest";

import { makeChargeInput } from "../infrastructure/payment/__fixtures__/monobank-fixtures";

import { createFakePayment } from "./fake-payment";

const RETURN_URL = "https://platform.example.test/athlete/profile";

describe("the fake Monobank of a charge", () => {
  it.each([
    ["the return address of a charge that the athlete started", RETURN_URL, RETURN_URL],
    ["no address for a charge of the run", undefined, ""],
  ])("holds %s", async (_name, customerReturnUrl, redirectUrl) => {
    const payment = createFakePayment();

    payment.hooks.onCharge = async () => undefined;
    await payment.port.chargeStoredCard(makeChargeInput({ customerReturnUrl }));

    expect(payment.invoices).toMatchObject([{ input: { redirectUrl } }]);
  });
});
