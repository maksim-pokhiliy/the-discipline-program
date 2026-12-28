import { describe, expect, it } from "vitest";

import {
  AlreadyCoveredError,
  AlreadySubscribedError,
  type AppError,
  NotForSaleError,
  PaymentProcessingError,
  PaymentsUnavailableError,
  PurchaseInProgressError,
} from "@repo/errors";

import { handleApiError } from "../error-handler";

const REQUEST_ID = "req-purchase-refusal";
const DETAILS = { subscriptionId: "clz00000000000000000sub1" };

type ErrorClass = new (message?: string, details?: Record<string, unknown>) => AppError;

type RefusalCase = [code: string, ErrorClass: ErrorClass, statusCode: number, message: string];

const CONFLICTS: RefusalCase[] = [
  ["ALREADY_SUBSCRIBED", AlreadySubscribedError, 409, "You already have this subscription"],
  ["ALREADY_COVERED", AlreadyCoveredError, 409, "Everything in this product is already paid for"],
  ["NOT_FOR_SALE", NotForSaleError, 409, "This product is not for sale"],
  ["PURCHASE_IN_PROGRESS", PurchaseInProgressError, 409, "Your payment page is being prepared"],
  ["PAYMENT_PROCESSING", PaymentProcessingError, 409, "Your payment is being processed"],
];

const UNAVAILABLE: RefusalCase = [
  "PAYMENTS_UNAVAILABLE",
  PaymentsUnavailableError,
  503,
  "Payments are unavailable",
];

describe("the refusals of a purchase", () => {
  it.each([...CONFLICTS, UNAVAILABLE])(
    "%s has a class with its status, its message and the details it is given",
    (code, Refusal, statusCode, message) => {
      expect(new Refusal()).toMatchObject({ code, statusCode, message });
      expect(new Refusal(undefined, DETAILS).details).toEqual(DETAILS);
    },
  );

  it.each(CONFLICTS)(
    "%s is answered with its code and its details",
    async (code, Refusal, statusCode, message) => {
      const response = handleApiError(new Refusal(undefined, DETAILS), REQUEST_ID);

      expect(response.status).toBe(statusCode);
      expect(await response.json()).toEqual({ error: { code, message, details: DETAILS } });
    },
  );

  it("PAYMENTS_UNAVAILABLE is answered with its code and message and without details", async () => {
    const [code, Refusal, statusCode, message] = UNAVAILABLE;
    const response = handleApiError(new Refusal(undefined, DETAILS), REQUEST_ID);

    expect(response.status).toBe(statusCode);
    expect(await response.json()).toEqual({ error: { code, message } });
  });
});
