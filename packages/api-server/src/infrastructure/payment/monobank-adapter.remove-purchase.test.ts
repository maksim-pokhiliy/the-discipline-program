import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BadGatewayError, InternalServerError, TimeoutError } from "@repo/errors";

import {
  emptyResponse,
  INVOICE_REMOVE_PATH,
  jsonResponse,
  makeAdapterConfig,
  NO_CONTENT_STATUS,
  OK_STATUS,
  OUTGOING_INVALID_MESSAGE,
  requestOf,
  SYNTHETIC_INVOICE_ID,
  TEST_API_URL,
  TEST_MERCHANT_TOKEN,
  textResponse,
} from "./__fixtures__/monobank-fixtures";
import { createMonobankAdapter } from "./monobank-adapter";
import type { PaymentPort } from "./port";

const ATTEMPT_TIMEOUT_MS = 10_000;
const MONOBANK_ERROR_BODY = { errCode: "1001", errText: "invoice not found" };
const FAILED_MESSAGE = "monobank failed the request";
const REJECTED_MESSAGE = "monobank rejected the request";

const rejectionOf = (pending: Promise<unknown>): Promise<unknown> =>
  pending.then(
    () => undefined,
    (error: unknown) => error,
  );

describe("removePurchase", () => {
  const fetchMock = vi.fn<typeof fetch>();
  let adapter: PaymentPort;

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    adapter = createMonobankAdapter(makeAdapterConfig({ fetch: fetchMock }));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("posts the invoice id and nothing else, with the merchant token", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(OK_STATUS, { status: "success" }));

    await adapter.removePurchase(SYNTHETIC_INVOICE_ID);

    const request = requestOf(fetchMock, 0);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(request.url).toBe(`${TEST_API_URL}${INVOICE_REMOVE_PATH}`);
    expect(request.init.method).toBe("POST");
    expect(request.headers).toEqual({
      "X-Token": TEST_MERCHANT_TOKEN,
      "Content-Type": "application/json",
    });
    expect(request.json).toEqual({ invoiceId: SYNTHETIC_INVOICE_ID });
  });

  it.each([
    ["a 200 with a JSON body", () => jsonResponse(OK_STATUS, { status: "success" })],
    ["a 200 with an empty body", () => emptyResponse(OK_STATUS)],
    ["a 200 with a body that is not JSON", () => textResponse(OK_STATUS, "<html>ok</html>")],
    ["a 204", () => emptyResponse(NO_CONTENT_STATUS)],
  ])("resolves to nothing on %s", async (_name, reply) => {
    fetchMock.mockResolvedValueOnce(reply());

    await expect(adapter.removePurchase(SYNTHETIC_INVOICE_ID)).resolves.toBeUndefined();
  });

  it.each([
    ["a 429", 429, BadGatewayError, FAILED_MESSAGE],
    ["a 500", 500, BadGatewayError, FAILED_MESSAGE],
    ["a 503", 503, BadGatewayError, FAILED_MESSAGE],
    ["a 400", 400, InternalServerError, REJECTED_MESSAGE],
    ["a 404", 404, InternalServerError, REJECTED_MESSAGE],
  ])("is sent once and throws on %s", async (_name, status, ErrorClass, message) => {
    fetchMock.mockImplementation(async () => jsonResponse(status, MONOBANK_ERROR_BODY));

    const captured = rejectionOf(adapter.removePurchase(SYNTHETIC_INVOICE_ID));

    await vi.runAllTimersAsync();

    const error = await captured;

    expect(error).toBeInstanceOf(ErrorClass);
    expect(error).toHaveProperty("message", message);
    expect(error).toHaveProperty("details", {
      path: INVOICE_REMOVE_PATH,
      status,
      ...MONOBANK_ERROR_BODY,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("is sent once and throws TimeoutError when the attempt is aborted", async () => {
    fetchMock.mockRejectedValue(new DOMException("aborted", "AbortError"));

    const captured = rejectionOf(adapter.removePurchase(SYNTHETIC_INVOICE_ID));

    await vi.runAllTimersAsync();

    const error = await captured;

    expect(error).toBeInstanceOf(TimeoutError);
    expect(error).toHaveProperty("details", {
      path: INVOICE_REMOVE_PATH,
      timeoutMs: ATTEMPT_TIMEOUT_MS,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("is sent once and throws BadGatewayError when Monobank cannot be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    const captured = rejectionOf(adapter.removePurchase(SYNTHETIC_INVOICE_ID));

    await vi.runAllTimersAsync();

    const error = await captured;

    expect(error).toBeInstanceOf(BadGatewayError);
    expect(error).toHaveProperty("details", { path: INVOICE_REMOVE_PATH });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refuses an empty reference and sends nothing", async () => {
    const error = await rejectionOf(adapter.removePurchase(""));

    expect(error).toBeInstanceOf(InternalServerError);
    expect(error).toHaveProperty("message", OUTGOING_INVALID_MESSAGE);
    expect(error).toHaveProperty("details", {
      path: INVOICE_REMOVE_PATH,
      issues: [{ path: "invoiceId", code: "too_small" }],
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
