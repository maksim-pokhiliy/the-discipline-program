import type * as NextServer from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GoneError, TooManyRequestsError } from "@repo/errors";

import {
  installIdempotencyStore,
  installRateLimiter,
  postRequest,
  routeContext,
} from "@app/test/athlete-route";
import { watchLogAndReports } from "@app/test/order-routes";

const { scheduled, sendLetterByLink, sendSoon } = vi.hoisted(() => ({
  scheduled: [] as (() => unknown)[],
  sendLetterByLink: vi.fn<(token: string) => Promise<void>>(),
  sendSoon: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServer>()),
  after: (task: () => unknown) => void scheduled.push(task),
}));
vi.mock("@repo/api-server/billing", () => ({
  billingOrderApi: { sendLetterByLink },
  billingEmailApi: { sendSoon },
}));

import { POST } from "./route";

const TOKEN = "synthetic-token-of-a-dead-link-0123456789-a";

const ask = async (): Promise<Response> =>
  POST(postRequest(`/api/invite/${TOKEN}/letter`), routeContext({ token: TOKEN }));

let readLogAndReports: () => string;

beforeEach(() => {
  readLogAndReports = watchLogAndReports();
  scheduled.length = 0;
  installRateLimiter();
  installIdempotencyStore();
  sendLetterByLink.mockReset().mockResolvedValue(undefined);
  sendSoon.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/invite/<token>/letter", () => {
  it("answers only that the letter is sent, and sends it after the answer", async () => {
    const response = await ask();
    const sentBefore = sendSoon.mock.calls.length;

    await Promise.allSettled(scheduled.map(async (task) => task()));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: "SENT" });
    expect(sendLetterByLink).toHaveBeenCalledExactlyOnceWith(TOKEN);
    expect({ sentBefore, sentAfter: sendSoon.mock.calls.length }).toEqual({
      sentBefore: 0,
      sentAfter: 1,
    });
  });

  it.each<[number, string, Error]>([
    [410, "GONE", new GoneError("This invite link is no longer valid")],
    [429, "TOO_MANY_REQUESTS", new TooManyRequestsError("Too many resends in 24 hours")],
    [500, "INTERNAL_SERVER_ERROR", new Error("synthetic failure")],
  ])("answers %s %s", async (status, code, error) => {
    sendLetterByLink.mockRejectedValue(error);

    const response = await ask();

    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error: { code } });
    expect(readLogAndReports()).not.toContain(TOKEN);
  });
});
