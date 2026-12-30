import { describe, expect, it } from "vitest";

import { athleteSubscriptionSchema } from "./subscription-api.schema";

const OFFER = athleteSubscriptionSchema.pick({ canRetryCharge: true, retriesLeft: true });

describe("the retry in athleteSubscriptionSchema", () => {
  it.each([
    ["a negative number of retries", { canRetryCharge: true, retriesLeft: -1 }],
    ["a broken number of retries", { canRetryCharge: true, retriesLeft: 1.5 }],
    ["no number of retries", { canRetryCharge: true }],
    ["no word on whether it is offered", { retriesLeft: 5 }],
  ])("is refused with %s", (_name, offer) => {
    expect(OFFER.safeParse(offer).success).toBe(false);
  });

  it.each([0, 5, 6])("may tell %i retries left", (retriesLeft) => {
    const offer = { canRetryCharge: false, retriesLeft };

    expect(OFFER.parse(offer)).toEqual(offer);
  });
});
