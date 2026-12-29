import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  captureAppError,
  captureThrownAppError,
  jsonResponse,
  makeAdapterConfig,
  makeChargeInput,
  makeChargeReply,
  makeInvoiceBody,
  OK_STATUS,
  SYNTHETIC_INVOICE_ID,
  textResponse,
} from "./__fixtures__/monobank-fixtures";
import { createMonobankAdapter } from "./monobank-adapter";
import type { PurchaseState } from "./port";

const BANK_TEXT = "SYNTHETIC-TEXT-OF-THE-BANK";
const UNREADABLE_CODE = "UNREADABLE_CODE";
const BAD_REQUEST_STATUS = 400;

const fetchMock = vi.fn<typeof fetch>();
const adapter = createMonobankAdapter(makeAdapterConfig({ fetch: fetchMock }));

const failedBody = (fields: Record<string, unknown>): string =>
  JSON.stringify(makeInvoiceBody({ status: "failure", ...fields }));

type Door = [name: string, read: (body: string) => Promise<PurchaseState>];

const DOORS: Door[] = [
  [
    "a status read",
    (body) => {
      fetchMock.mockResolvedValueOnce(textResponse(OK_STATUS, body));

      return adapter.fetchPurchase(SYNTHETIC_INVOICE_ID);
    },
  ],
  ["a message", async (body) => adapter.parseWebhook(body)],
];

beforeEach(() => {
  fetchMock.mockReset();
});

describe.each(DOORS)("the failure code told by %s", (_name, read) => {
  it.each(["6", "59", "1034", "123456"])("is the errCode %j of the invoice", async (errCode) => {
    expect(await read(failedBody({ errCode }))).toMatchObject({
      status: "FAILED",
      failureCode: errCode,
    });
  });

  it.each([
    ["seven digits", "1234567"],
    ["letters", "DECLINED"],
    ["digits and letters", "59a"],
    ["a sign before the digits", "-59"],
    ["a dot between the digits", "5.9"],
    ["a space after the digits", "59 "],
    ["a line break after the digits", "59\n"],
    ["digits of another script", "٥٩"],
  ])("is a code of ours for %s", async (_label, errCode) => {
    expect((await read(failedBody({ errCode }))).failureCode).toBe(UNREADABLE_CODE);
  });

  it.each([
    ["is missing", {}],
    ["is null", { errCode: null }],
    ["is empty", { errCode: "" }],
  ])("is null and the invoice stays readable when the errCode %s", async (_label, fields) => {
    expect(await read(failedBody(fields))).toMatchObject({
      providerRef: SYNTHETIC_INVOICE_ID,
      status: "FAILED",
      failureCode: null,
    });
  });

  it.each([
    ["a number", 59],
    ["a boolean", true],
    ["an object", { code: "59" }],
  ])(
    "is a code of ours and the invoice stays readable when the errCode is %s",
    async (_label, errCode) => {
      expect(await read(failedBody({ errCode }))).toMatchObject({
        providerRef: SYNTHETIC_INVOICE_ID,
        status: "FAILED",
        failureCode: UNREADABLE_CODE,
      });
    },
  );
});

describe("the text the bank gives as the reason of a failure", () => {
  it.each(DOORS)("is in no state told by %s", async (_name, read) => {
    const state = await read(failedBody({ errCode: "59", failureReason: BANK_TEXT }));

    expect(JSON.stringify(state)).not.toContain(BANK_TEXT);
  });

  it("is in no outcome of a charge", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(OK_STATUS, makeChargeReply({ status: "failure", failureReason: BANK_TEXT })),
    );

    const outcome = await adapter.chargeStoredCard(makeChargeInput());

    expect(outcome.status).toBe("FAILED");
    expect(JSON.stringify(outcome)).not.toContain(BANK_TEXT);
  });

  it("is in no error of an invoice that cannot be read", () => {
    const error = captureThrownAppError(() =>
      adapter.parseWebhook(failedBody({ amount: "4900", failureReason: BANK_TEXT })),
    );

    expect(`${error.message} ${JSON.stringify(error.details)}`).not.toContain(BANK_TEXT);
  });

  it("is in no error of a request that monobank rejects", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(BAD_REQUEST_STATUS, {
        errCode: "1001",
        errText: "invalid request",
        failureReason: BANK_TEXT,
      }),
    );

    const error = await captureAppError(adapter.chargeStoredCard(makeChargeInput()));

    expect(`${error.message} ${JSON.stringify(error.details)}`).not.toContain(BANK_TEXT);
  });
});
