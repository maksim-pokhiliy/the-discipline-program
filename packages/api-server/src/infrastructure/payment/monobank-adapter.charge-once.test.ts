import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "@repo/errors";

import {
  jsonResponse,
  makeAdapterConfig,
  makeChargeInput,
  makeChargeReply,
  OK_STATUS,
  SYNTHETIC_CARD_TOKEN,
  textResponse,
} from "./__fixtures__/monobank-fixtures";
import { createMonobankAdapter } from "./monobank-adapter";

const ECHO = { errCode: "1001", errText: `no card ${SYNTHETIC_CARD_TOKEN}` };

const fetchMock = vi.fn<typeof fetch>();
const adapter = createMonobankAdapter(makeAdapterConfig({ fetch: fetchMock }));

const answering =
  (status: number, body: Record<string, unknown> = ECHO): typeof fetch =>
  async () =>
    jsonResponse(status, body);

const silent: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => {
      reject(new DOMException("aborted", "AbortError"));
    });
  });

const unreachable: typeof fetch = async () => {
  throw new TypeError(`fetch failed for ${SYNTHETIC_CARD_TOKEN}`);
};

const settledText = async (charge: Promise<unknown>): Promise<string> => {
  try {
    return JSON.stringify(await charge);
  } catch (error) {
    if (error instanceof AppError) {
      return `${error.message} ${JSON.stringify(error.details)}`;
    }

    throw error;
  }
};

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a charge of a stored card", () => {
  it.each<[string, typeof fetch]>([
    ["success", answering(OK_STATUS, makeChargeReply())],
    ["failure", answering(OK_STATUS, makeChargeReply({ status: "failure" }))],
    ["processing", answering(OK_STATUS, makeChargeReply({ status: "processing" }))],
    ["a reply that cannot be read", async () => textResponse(OK_STATUS, SYNTHETIC_CARD_TOKEN)],
    ["400", answering(400)],
    ["401", answering(401)],
    ["403", answering(403)],
    ["404", answering(404)],
    ["429", answering(429)],
    ["500", answering(500)],
    ["503", answering(503)],
    ["no connection", unreachable],
    ["no answer in time", silent],
  ])("is sent once and tells no card when it meets %s", async (_name, reply) => {
    fetchMock.mockImplementation(reply);

    const settled = settledText(adapter.chargeStoredCard(makeChargeInput()));

    await vi.runAllTimersAsync();

    expect(await settled).not.toContain(SYNTHETIC_CARD_TOKEN);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
