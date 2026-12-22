import { describe, expect, it } from "vitest";

import { ForbiddenError, SubscriptionInactiveError } from "@repo/errors";

import { parseErrorResponse } from "../client-error-mapping";

const URL_OF_WRITE = "https://example.test/api/platform/athlete/performed-sessions";
const SESSION_ID = "clz00000000000000000sess1";

const forbiddenResponse = (error: Record<string, unknown>): Response =>
  new Response(JSON.stringify({ error }), {
    status: 403,
    headers: { "content-type": "application/json" },
  });

describe("parseErrorResponse on a 403", () => {
  it("maps the code SUBSCRIPTION_INACTIVE to SubscriptionInactiveError with the server's message and details", async () => {
    const error = await parseErrorResponse(
      forbiddenResponse({
        code: "SUBSCRIPTION_INACTIVE",
        message: "Not saved. Your subscription is inactive.",
        details: { sessionId: SESSION_ID },
      }),
      URL_OF_WRITE,
    );

    expect(error).toBeInstanceOf(SubscriptionInactiveError);
    expect(error).not.toBeInstanceOf(ForbiddenError);
    expect(error.statusCode).toBe(403);
    expect(error.code).toBe("SUBSCRIPTION_INACTIVE");
    expect(error.message).toBe("Not saved. Your subscription is inactive.");
    expect(error.details).toMatchObject({ sessionId: SESSION_ID });
  });

  it.each([
    ["the code FORBIDDEN", { code: "FORBIDDEN", message: "Forbidden" }],
    ["no code", { message: "Forbidden" }],
  ])("keeps ForbiddenError for %s", async (_case, body) => {
    const error = await parseErrorResponse(forbiddenResponse(body), URL_OF_WRITE);

    expect(error).toBeInstanceOf(ForbiddenError);
    expect(error).not.toBeInstanceOf(SubscriptionInactiveError);
    expect(error.statusCode).toBe(403);
    expect(error.code).toBe("FORBIDDEN");
  });
});
