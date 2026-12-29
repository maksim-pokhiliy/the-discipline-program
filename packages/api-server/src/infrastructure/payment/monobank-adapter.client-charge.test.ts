import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "@repo/errors";

import {
  jsonResponse,
  makeAdapterConfig,
  makeChargeInput,
  makeChargeReply,
  OK_STATUS,
  OUTGOING_INVALID_MESSAGE,
  requestOf,
  SYNTHETIC_CARD_TOKEN,
  textResponse,
  WALLET_PAYMENT_PATH,
} from "./__fixtures__/monobank-fixtures";
import { createMonobankAdapter } from "./monobank-adapter";

const RETURN_URL = "https://platform.example.test/athlete/profile";
const MERCHANT_BODY =
  '{"cardToken":"synthetic-card-token-01","amount":4900,"ccy":980,"initiationKind":"merchant",' +
  '"merchantPaymInfo":{"reference":"clz00000000000000000pur1",' +
  '"destination":"Discipline program, 4 weeks","basketOrder":[{"name":"Discipline program",' +
  '"qty":1,"sum":4900,"total":4900,"unit":"шт.","code":"clz00000000000000000prd1"}]},' +
  '"paymentType":"debit",' +
  '"webHookUrl":"https://platform.example.test/api/billing/monobank/webhook"}';
const ECHO = { errCode: "1001", errText: `no card ${SYNTHETIC_CARD_TOKEN}` };

const fetchMock = vi.fn<typeof fetch>();
const adapter = createMonobankAdapter(makeAdapterConfig({ fetch: fetchMock }));
const clientCharge = () => makeChargeInput({ customerReturnUrl: RETURN_URL });

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => jsonResponse(OK_STATUS, makeChargeReply()));
});

describe("a stored-card charge without a return address", () => {
  it.each([
    ["absent", {}],
    ["undefined", { customerReturnUrl: undefined }],
  ])("is sent byte for byte as a merchant's when it is %s", async (_name, address) => {
    await adapter.chargeStoredCard(makeChargeInput(address));

    expect(requestOf(fetchMock, 0).body).toBe(MERCHANT_BODY);
  });
});

describe("a stored-card charge with a return address", () => {
  it("is the client's, returns to that address and is otherwise the same", async () => {
    await adapter.chargeStoredCard(clientCharge());

    expect(requestOf(fetchMock, 0).json).toEqual({
      ...JSON.parse(MERCHANT_BODY),
      initiationKind: "client",
      redirectUrl: RETURN_URL,
    });
  });

  it.each(["not a url", "/athlete/profile", ""])(
    "is refused before it is sent when the address is %j",
    async (customerReturnUrl) => {
      const error: unknown = await adapter
        .chargeStoredCard(makeChargeInput({ customerReturnUrl }))
        .catch((refusal: unknown) => refusal);

      expect(fetchMock).not.toHaveBeenCalled();
      expect(error).toMatchObject({
        message: OUTGOING_INVALID_MESSAGE,
        statusCode: 500,
        details: { path: WALLET_PAYMENT_PATH, issues: expect.any(Array) },
      });
      expect(JSON.stringify(error)).not.toContain(SYNTHETIC_CARD_TOKEN);
    },
  );

  it.each<[string, () => Promise<Response>]>([
    ["a success", async () => jsonResponse(OK_STATUS, makeChargeReply())],
    ["a 400", async () => jsonResponse(400, ECHO)],
    ["a 500", async () => jsonResponse(500, ECHO)],
    ["a reply nobody can read", async () => textResponse(OK_STATUS, SYNTHETIC_CARD_TOKEN)],
    [
      "no connection",
      async () => {
        throw new TypeError(`fetch failed for ${SYNTHETIC_CARD_TOKEN}`);
      },
    ],
  ])("is sent once as the client's and tells no card after %s", async (_name, reply) => {
    fetchMock.mockImplementation(reply);

    const told = await adapter.chargeStoredCard(clientCharge()).then(
      (answer) => JSON.stringify(answer),
      (error: unknown) =>
        error instanceof AppError
          ? `${error.message} ${JSON.stringify(error.details)}`
          : String(error),
    );

    expect(requestOf(fetchMock, 0).json).toMatchObject({ initiationKind: "client" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(told).not.toContain(SYNTHETIC_CARD_TOKEN);
  });
});
