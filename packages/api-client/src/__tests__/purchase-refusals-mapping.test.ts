import { describe, expect, it } from "vitest";

import {
  AlreadyCoveredError,
  AlreadySubscribedError,
  type AppError,
  ConflictError,
  NotForSaleError,
  PaymentProcessingError,
  PaymentsUnavailableError,
  PurchaseInProgressError,
  ServiceUnavailableError,
} from "@repo/errors";

import { parseErrorResponse } from "../client-error-mapping";

const URL_OF_PURCHASE = "https://example.test/api/platform/athlete/purchases";
const SUBSCRIPTION_ID = "clz00000000000000000sub1";

type ErrorClass = new (message?: string, details?: Record<string, unknown>) => AppError;

const refusal = (status: number, error: Record<string, unknown>): Response =>
  new Response(JSON.stringify({ error }), {
    status,
    headers: { "content-type": "application/json" },
  });

const CONFLICTS: [code: string, ErrorClass: ErrorClass][] = [
  ["ALREADY_SUBSCRIBED", AlreadySubscribedError],
  ["ALREADY_COVERED", AlreadyCoveredError],
  ["NOT_FOR_SALE", NotForSaleError],
  ["PURCHASE_IN_PROGRESS", PurchaseInProgressError],
  ["PAYMENT_PROCESSING", PaymentProcessingError],
];

describe("parseErrorResponse on a refusal of a purchase", () => {
  it.each(CONFLICTS)("maps the code %s to its own class", async (code, Refusal) => {
    const error = await parseErrorResponse(
      refusal(409, {
        code,
        message: "Not sold.",
        details: { subscriptionId: SUBSCRIPTION_ID },
      }),
      URL_OF_PURCHASE,
    );

    expect(error).toBeInstanceOf(Refusal);
    expect(error).toMatchObject({ code, statusCode: 409, message: "Not sold." });
    expect(error.details).toMatchObject({ subscriptionId: SUBSCRIPTION_ID });
  });

  it("maps the code PAYMENTS_UNAVAILABLE to its own class", async () => {
    const error = await parseErrorResponse(
      refusal(503, { code: "PAYMENTS_UNAVAILABLE", message: "Payments are unavailable" }),
      URL_OF_PURCHASE,
    );

    expect(error).toBeInstanceOf(PaymentsUnavailableError);
    expect(error).toMatchObject({ code: "PAYMENTS_UNAVAILABLE", statusCode: 503 });
  });

  it("keeps ConflictError for a plain 409", async () => {
    const error = await parseErrorResponse(
      refusal(409, { code: "ALREADY_EXISTS", message: "Resource already exists" }),
      URL_OF_PURCHASE,
    );

    expect(error).toBeInstanceOf(ConflictError);
    expect(error.code).toBe("ALREADY_EXISTS");
  });

  it("keeps ServiceUnavailableError for a plain 503", async () => {
    const error = await parseErrorResponse(
      refusal(503, { code: "SERVICE_UNAVAILABLE", message: "Service unavailable" }),
      URL_OF_PURCHASE,
    );

    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect(error.code).toBe("SERVICE_UNAVAILABLE");
  });
});
