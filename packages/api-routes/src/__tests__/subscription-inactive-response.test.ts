import { describe, expect, it } from "vitest";

import { SubscriptionInactiveError } from "@repo/errors";

import { handleApiError } from "../error-handler";

const SESSION_ID = "clz00000000000000000sess1";
const REQUEST_ID = "req-subscription-inactive";

describe("handleApiError on a SubscriptionInactiveError", () => {
  it("answers 403 with the code, the message and the details", async () => {
    const response = handleApiError(
      new SubscriptionInactiveError("Not saved. Your subscription is inactive.", {
        sessionId: SESSION_ID,
      }),
      REQUEST_ID,
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: {
        code: "SUBSCRIPTION_INACTIVE",
        message: "Not saved. Your subscription is inactive.",
        details: { sessionId: SESSION_ID },
      },
    });
  });
});
