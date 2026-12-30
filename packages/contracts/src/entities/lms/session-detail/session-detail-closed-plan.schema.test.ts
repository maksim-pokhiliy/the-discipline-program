import { describe, expect, it } from "vitest";

import { sessionDetailResponseSchema } from "./session-detail-api.schema";

const CLOSED_SESSION = {
  access: "CLOSED",
  planId: "clz00000000000000000pln1",
  planTitle: "Strength Cycle",
};

const isAccepted = (body: Record<string, unknown>): boolean =>
  sessionDetailResponseSchema.safeParse(body).success;

describe("the plan of a closed session in sessionDetailResponseSchema", () => {
  it.each([
    ["no id of the plan", { access: "CLOSED", planTitle: "Strength Cycle" }],
    ["an id that is not a cuid", { ...CLOSED_SESSION, planId: "not-a-cuid" }],
  ])("is refused with %s", (_name, body) => {
    expect(isAccepted(CLOSED_SESSION)).toBe(true);
    expect(isAccepted(body)).toBe(false);
  });

  it("comes without a reason and without a subscription", () => {
    expect(
      sessionDetailResponseSchema.parse({
        ...CLOSED_SESSION,
        closedReason: "PAYMENT_FAILED",
        subscriptionId: "clz00000000000000000sub1",
      }),
    ).toEqual(CLOSED_SESSION);
  });
});
