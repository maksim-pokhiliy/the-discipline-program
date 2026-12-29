import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BadGatewayError, InternalServerError, TimeoutError } from "@repo/errors";

import {
  captureAppError,
  jsonResponse,
  makeAdapterConfig,
  OK_STATUS,
  requestOf,
  SYNTHETIC_AMOUNT_CENTS,
  SYNTHETIC_INVOICE_DATE,
  SYNTHETIC_INVOICE_ID,
  TEST_API_URL,
  TEST_MERCHANT_TOKEN,
  textResponse,
  UAH_CCY,
} from "./__fixtures__/monobank-fixtures";
import { createMonobankAdapter } from "./monobank-adapter";

const STATEMENT_PATH = "/api/merchant/statement";
const READ_ATTEMPTS = 3;
const SERVICE_UNAVAILABLE_STATUS = 503;
const MONOBANK_ERROR_BODY = { errCode: "1001", errText: "invalid 'from'" };
const PERIOD = {
  from: new Date("2027-03-10T11:50:00.000Z"),
  to: new Date("2027-03-10T13:00:00.000Z"),
};

const fetchMock = vi.fn<typeof fetch>();
const adapter = createMonobankAdapter(makeAdapterConfig({ fetch: fetchMock }));

const itemOf = (fields: Record<string, unknown> = {}): Record<string, unknown> => ({
  invoiceId: SYNTHETIC_INVOICE_ID,
  status: "success",
  maskedPan: "424242******4242",
  date: SYNTHETIC_INVOICE_DATE,
  amount: SYNTHETIC_AMOUNT_CENTS,
  ccy: UAH_CCY,
  reference: "synthetic-reference-1",
  ...fields,
});

const answerWith = (list: unknown): void => {
  fetchMock.mockResolvedValueOnce(jsonResponse(OK_STATUS, { list }));
};

const unixSeconds = (instant: string): string => String(new Date(instant).getTime() / 1_000);

const rejectionOf = (call: Promise<unknown>): Promise<unknown> =>
  call.then(
    () => null,
    (error: unknown) => error,
  );

beforeEach(() => {
  fetchMock.mockReset();
});

describe("listPayments and the request it sends", () => {
  it("sends one GET with the merchant token and no body", async () => {
    answerWith([]);
    await adapter.listPayments(PERIOD);

    const { init, headers, body } = requestOf(fetchMock, 0);

    expect({ method: init.method, headers, body }).toEqual({
      method: "GET",
      headers: { "X-Token": TEST_MERCHANT_TOKEN },
      body: undefined,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["whole seconds as they are", "11:50:00.000", "13:00:00.000", "11:50:00Z", "13:00:00Z"],
    ["a start down and an end up", "11:50:00.999", "13:00:00.001", "11:50:00Z", "13:00:01Z"],
  ])("asks for %s, in unix seconds", async (_name, from, to, askedFrom, askedTo) => {
    answerWith([]);
    await adapter.listPayments({
      from: new Date(`2027-03-10T${from}Z`),
      to: new Date(`2027-03-10T${to}Z`),
    });

    const url = new URL(requestOf(fetchMock, 0).url);

    expect(`${url.origin}${url.pathname}`).toBe(`${TEST_API_URL}${STATEMENT_PATH}`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      from: unixSeconds(`2027-03-10T${askedFrom}`),
      to: unixSeconds(`2027-03-10T${askedTo}`),
    });
  });
});

describe("listPayments and the statement it reads", () => {
  it("returns the invoice and the reference of every item in the order received", async () => {
    answerWith([
      itemOf({ invoiceId: "invoice-b", reference: "reference-b" }),
      itemOf({ invoiceId: "invoice-c", reference: "reference-c" }),
      itemOf({ invoiceId: "invoice-a", reference: "reference-a" }),
    ]);

    expect(await adapter.listPayments(PERIOD)).toStrictEqual([
      { providerRef: "invoice-b", reference: "reference-b" },
      { providerRef: "invoice-c", reference: "reference-c" },
      { providerRef: "invoice-a", reference: "reference-a" },
    ]);
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
  ])("returns null for a reference that is %s", async (_name, reference) => {
    answerWith([itemOf({ reference })]);

    expect(await adapter.listPayments(PERIOD)).toStrictEqual([
      { providerRef: SYNTHETIC_INVOICE_ID, reference: null },
    ]);
  });

  it("returns no payment for an empty list", async () => {
    answerWith([]);

    expect(await adapter.listPayments(PERIOD)).toStrictEqual([]);
  });

  it("keeps an item with a status it does not know", async () => {
    answerWith([itemOf({ invoiceId: "invoice-a", status: "SYNTHETIC-UNKNOWN" }), itemOf()]);

    expect(await adapter.listPayments(PERIOD)).toMatchObject([
      { providerRef: "invoice-a" },
      { providerRef: SYNTHETIC_INVOICE_ID },
    ]);
  });

  it.each<[string, unknown]>([
    ["an item without its invoice", { list: [itemOf(), itemOf({ invoiceId: undefined })] }],
    ["no list", {}],
    ["a list that is an object", { list: {} }],
  ])("refuses a body with %s and names the issues", async (_name, body) => {
    fetchMock.mockResolvedValueOnce(jsonResponse(OK_STATUS, body));

    const error = await rejectionOf(adapter.listPayments(PERIOD));

    expect(error).toBeInstanceOf(BadGatewayError);
    expect(error).toMatchObject({
      details: {
        issues: expect.arrayContaining([expect.objectContaining({ path: expect.any(String) })]),
      },
    });
  });
});

const failWith = async <Failure>(
  capture: () => Promise<Failure>,
  reply: typeof fetch,
): Promise<{ error: Failure; attempts: number }> => {
  fetchMock.mockReset().mockImplementation(reply);

  const captured = capture();

  await vi.runAllTimersAsync();

  return { error: await captured, attempts: fetchMock.mock.calls.length };
};

const answering =
  (status: number): typeof fetch =>
  async () =>
    jsonResponse(status, MONOBANK_ERROR_BODY);

const unreachable: typeof fetch = async () => {
  throw new TypeError("fetch failed");
};

const silent: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => {
      reject(new DOMException("aborted", "AbortError"));
    });
  });

describe("listPayments when monobank fails it", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["400", answering(400), InternalServerError, 1],
    ["401", answering(401), InternalServerError, 1],
    ["403", answering(403), InternalServerError, 1],
    ["429", answering(429), BadGatewayError, READ_ATTEMPTS],
    ["500", answering(500), BadGatewayError, READ_ATTEMPTS],
    ["503", answering(503), BadGatewayError, READ_ATTEMPTS],
    ["no connection", unreachable, BadGatewayError, READ_ATTEMPTS],
    ["no answer in time", silent, TimeoutError, READ_ATTEMPTS],
  ])("fails as a status read does at %s", async (_name, reply, errorClass, attempts) => {
    const list = await failWith(() => rejectionOf(adapter.listPayments(PERIOD)), reply);
    const status = await failWith(
      () => captureAppError(adapter.fetchPurchase(SYNTHETIC_INVOICE_ID)),
      reply,
    );

    expect(list.error).toBeInstanceOf(errorClass);
    expect(list.error).toHaveProperty("details", {
      ...status.error.details,
      path: STATEMENT_PATH,
    });
    expect([list.attempts, status.attempts]).toEqual([attempts, attempts]);
  });

  it("returns the payments when a later attempt succeeds", async () => {
    fetchMock.mockResolvedValueOnce(textResponse(SERVICE_UNAVAILABLE_STATUS, "unavailable"));
    answerWith([itemOf()]);

    const listed = expect(adapter.listPayments(PERIOD)).resolves.toHaveLength(1);

    await vi.runAllTimersAsync();
    await listed;

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
