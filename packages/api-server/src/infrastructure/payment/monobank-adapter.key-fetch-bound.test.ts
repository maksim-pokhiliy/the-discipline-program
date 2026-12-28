import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BadGatewayError, InternalServerError } from "@repo/errors";

import {
  captureAppError,
  generateSigningKey,
  jsonResponse,
  makeAdapterConfig,
  OK_STATUS,
  publicKeyValueOf,
  readTestPublicKeyValue,
  readWebhookCapture,
  signBody,
  UNAUTHORIZED_STATUS,
} from "./__fixtures__/monobank-fixtures";
import { createMonobankAdapter } from "./monobank-adapter";
import type { PaymentPort, SignedWebhook } from "./port";

const WINDOW_MS = 60_000;
const COLD_FETCHES = 5;
const MS_BETWEEN_FETCHES = 10_000;
const UNAUTHORIZED_BODY = { errCode: "UNAUTHORIZED", errText: "invalid token" };
const MALFORMED_SIGNATURE = "not-base64!!";

const success = readWebhookCapture("success");
const malformed: SignedWebhook = { rawBody: success.rawBody, signature: MALFORMED_SIGNATURE };

const refusedReply = async (): Promise<Response> =>
  jsonResponse(UNAUTHORIZED_STATUS, UNAUTHORIZED_BODY);
const unreadableKeyReply = async (): Promise<Response> =>
  jsonResponse(OK_STATUS, { key: "not-a-key" });
const keyReply = async (): Promise<Response> =>
  jsonResponse(OK_STATUS, { key: readTestPublicKeyValue() });

describe("the fetches of the webhook key while none is held", () => {
  const fetchMock = vi.fn<typeof fetch>();
  let adapter: PaymentPort;

  const failTimes = async (times: number, msBetween = 0): Promise<void> => {
    for (let attempt = 0; attempt < times; attempt++) {
      await captureAppError(adapter.verifyWebhook(success));
      vi.advanceTimersByTime(msBetween);
    }
  };

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    fetchMock.mockImplementation(refusedReply);
    adapter = createMonobankAdapter(
      makeAdapterConfig({ fetch: fetchMock, webhookPublicKey: undefined }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stop at five within a minute", async () => {
    await failTimes(COLD_FETCHES, MS_BETWEEN_FETCHES);
    vi.advanceTimersByTime(WINDOW_MS - 1 - COLD_FETCHES * MS_BETWEEN_FETCHES);
    await captureAppError(adapter.verifyWebhook(success));

    expect(fetchMock).toHaveBeenCalledTimes(COLD_FETCHES);
  });

  it("leave a sixth message with the failure of the last one", async () => {
    await failTimes(COLD_FETCHES - 1);
    fetchMock.mockImplementationOnce(unreadableKeyReply);

    const last = await captureAppError(adapter.verifyWebhook(success));
    const sixth = await captureAppError(adapter.verifyWebhook(success));

    expect(last).toBeInstanceOf(BadGatewayError);
    expect(sixth).toBeInstanceOf(BadGatewayError);
    expect(sixth.message).toBe(last.message);
    expect(sixth).not.toBeInstanceOf(InternalServerError);
  });

  it("start again a minute after the first", async () => {
    await failTimes(COLD_FETCHES + 1);
    vi.advanceTimersByTime(WINDOW_MS);
    fetchMock.mockImplementation(keyReply);

    await expect(adapter.verifyWebhook(success)).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(COLD_FETCHES + 1);
  });

  it("count once for the messages that arrive together", async () => {
    const together = Array.from({ length: COLD_FETCHES }, () =>
      captureAppError(adapter.verifyWebhook(success)),
    );

    await Promise.all(together);
    await failTimes(COLD_FETCHES);

    expect(fetchMock).toHaveBeenCalledTimes(COLD_FETCHES);
  });

  it("are neither started nor used up by malformed signatures", async () => {
    for (let attempt = 0; attempt < COLD_FETCHES; attempt++) {
      await expect(adapter.verifyWebhook(malformed)).resolves.toBe(false);
    }

    expect(fetchMock).not.toHaveBeenCalled();

    await failTimes(COLD_FETCHES);

    expect(fetchMock).toHaveBeenCalledTimes(COLD_FETCHES);
  });

  it("do not hold back the refetch of a rotated key once one of them succeeded", async () => {
    const rotatedAway = generateSigningKey();
    const signedWithRotatedAwayKey: SignedWebhook = {
      rawBody: success.rawBody,
      signature: signBody(rotatedAway.privateKey, success.rawBody),
    };

    await failTimes(COLD_FETCHES - 1);
    fetchMock.mockImplementation(async () =>
      jsonResponse(OK_STATUS, { key: publicKeyValueOf(rotatedAway.publicKey) }),
    );

    await expect(adapter.verifyWebhook(signedWithRotatedAwayKey)).resolves.toBe(true);

    vi.advanceTimersByTime(WINDOW_MS);
    fetchMock.mockImplementation(keyReply);

    await expect(adapter.verifyWebhook(success)).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(COLD_FETCHES + 1);
  });
});
