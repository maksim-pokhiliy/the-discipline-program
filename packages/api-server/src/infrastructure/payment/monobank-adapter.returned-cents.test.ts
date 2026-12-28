import { describe, expect, it, vi } from "vitest";

import {
  makeAdapterConfig,
  makeInvoiceBody,
  OK_STATUS,
  SYNTHETIC_INVOICE_DATE,
  SYNTHETIC_INVOICE_ID,
  SYNTHETIC_MODIFIED_DATE,
  textResponse,
  UAH_CCY,
} from "./__fixtures__/monobank-fixtures";
import { createMonobankAdapter } from "./monobank-adapter";

const AMOUNT_CENTS = 100;

const fetchMock = vi.fn<typeof fetch>();
const adapter = createMonobankAdapter(makeAdapterConfig({ fetch: fetchMock }));

const cancelOf = (amount: unknown, status = "success"): Record<string, unknown> => ({
  status,
  amount,
  ccy: UAH_CCY,
  createdDate: SYNTHETIC_INVOICE_DATE,
  modifiedDate: SYNTHETIC_MODIFIED_DATE,
});

const bodyOf = (status: string, fields: Record<string, unknown> = {}): string =>
  JSON.stringify(makeInvoiceBody({ status, amount: AMOUNT_CENTS, ...fields }));

const returnedOf = (status: string, fields: Record<string, unknown> = {}): number | null =>
  adapter.parseWebhook(bodyOf(status, fields)).returnedCents;

describe("the returned sum of a successful invoice with a successful cancel of 10 out of 100", () => {
  it.each([
    ["60", { finalAmount: 60 }, 40],
    ["0", { finalAmount: 0 }, 100],
    ["absent", {}, 10],
    ["120", { finalAmount: 120 }, 10],
  ])("with a final amount of %s", (_name, fields, returnedCents) => {
    expect(returnedOf("success", { ...fields, cancelList: [cancelOf(10)] })).toBe(returnedCents);
  });
});

describe("the returned sum of a successful invoice without a successful cancel", () => {
  it.each([60, 0, 100])("is 0 with a final amount of %i", (finalAmount) => {
    expect(returnedOf("success", { finalAmount })).toBe(0);
  });

  it.each([
    ["an empty cancel list", []],
    ["a cancel in progress", [cancelOf(40, "processing")]],
    ["a failed cancel", [cancelOf(40, "failure")]],
  ])("is 0 with a final amount of 60 and %s", (_name, cancelList) => {
    expect(returnedOf("success", { finalAmount: 60, cancelList })).toBe(0);
  });

  it("is unknown without a final amount and known with one", () => {
    expect({
      without: returnedOf("success"),
      with: returnedOf("success", { finalAmount: 100 }),
    }).toEqual({ without: null, with: 0 });
  });
});

describe("the returned sum by the cancel list of an invoice of 100", () => {
  it.each(["success", "reversed"])("adds up the successful cancels of a %s one", (status) => {
    expect(returnedOf(status, { cancelList: [cancelOf(30), cancelOf(20)] })).toBe(50);
  });

  it("leaves out the cancels of another status", () => {
    const cancelList = [cancelOf(30), cancelOf(20, "processing"), cancelOf(15, "failure")];

    expect(returnedOf("success", { cancelList })).toBe(30);
  });

  it("is never more than the invoice", () => {
    expect(returnedOf("success", { cancelList: [cancelOf(80), cancelOf(70)] })).toBe(100);
  });

  it("wins over a final amount that tells less", () => {
    const cancelList = [cancelOf(30), cancelOf(20)];

    expect(returnedOf("success", { finalAmount: 60, cancelList })).toBe(50);
  });
});

describe("the returned sum of a reversed invoice of 100", () => {
  it.each([
    [60, 40],
    [0, 100],
    [100, 0],
    [120, 0],
  ])("with a final amount of %i and no cancel list is %i", (finalAmount, returnedCents) => {
    expect(returnedOf("reversed", { finalAmount })).toBe(returnedCents);
  });

  it("is unknown when the body tells neither, and known when it tells one", () => {
    expect({
      neither: returnedOf("reversed"),
      one: returnedOf("reversed", { finalAmount: 60 }),
    }).toEqual({ neither: null, one: 40 });
  });

  it("is told by a status read as by a message", async () => {
    fetchMock.mockResolvedValueOnce(
      textResponse(OK_STATUS, bodyOf("reversed", { finalAmount: 60 })),
    );

    expect((await adapter.fetchPurchase(SYNTHETIC_INVOICE_ID)).returnedCents).toBe(40);
  });
});

describe.each(["success", "reversed"])(
  "the returned sum of a %s invoice of 100 whose successful cancel names no amount",
  (status) => {
    const cancelWithoutAmount = cancelOf(undefined);

    it.each([
      [0, 100],
      [60, 40],
      [100, 0],
    ])("follows a final amount of %i and is %i", (finalAmount, returnedCents) => {
      expect(returnedOf(status, { finalAmount, cancelList: [cancelWithoutAmount] })).toBe(
        returnedCents,
      );
    });

    it("still counts the sound cancel beside it", () => {
      expect(returnedOf(status, { cancelList: [cancelWithoutAmount, cancelOf(30)] })).toBe(30);
    });
  },
);

describe("a refund field that cannot be read", () => {
  it.each([
    ["a string", "60"],
    ["a negative number", -60],
    ["null", null],
  ])("counts as absent when the final amount is %s", (_name, finalAmount) => {
    expect(returnedOf("success", { finalAmount, cancelList: [cancelOf(10)] })).toBe(10);
  });

  it.each([
    ["a string", "success"],
    ["an object", { status: "success", amount: 40 }],
    ["a list of texts", ["success"]],
    ["a list with a null", [null]],
    ["a list whose entry has a string amount", [cancelOf("40")]],
    ["a list whose entry has a negative amount", [cancelOf(-40)]],
    ["a list with a good entry beside a broken one", [cancelOf(40), cancelOf("10")]],
  ])("counts as absent when the cancel list is %s", (_name, cancelList) => {
    expect(returnedOf("success", { finalAmount: 60, cancelList })).toBe(0);
  });
});

describe("the statuses that tell a returned sum", () => {
  it("are success and reversed, whatever the fields say", () => {
    const fields = { finalAmount: 60, cancelList: [cancelOf(10)] };
    const statuses = ["created", "processing", "hold", "success", "failure", "reversed", "expired"];

    expect(
      Object.fromEntries(statuses.map((status) => [status, returnedOf(status, fields)])),
    ).toEqual({
      created: null,
      processing: null,
      hold: null,
      success: 40,
      failure: null,
      reversed: 40,
      expired: null,
    });
  });
});
