import * as Sentry from "@sentry/nextjs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createSentryClientInit } from "./client-init";

vi.mock("@sentry/nextjs", () => ({
  init: vi.fn(),
  replayIntegration: vi.fn(() => ({ name: "Replay" })),
}));

const TOKEN = "synthetic_token-synthetic_token-synthetic_0";
const SECRET_PATH = `/reset-password/${TOKEN}`;

const optionsAt = (pathname: string) => {
  vi.stubGlobal("location", { pathname });
  createSentryClientInit({
    dsn: "https://publickey@sentry.example.test/1",
    environment: "test",
    tracesSampleRate: 1,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 1,
  })();

  return vi.mocked(Sentry.init).mock.lastCall?.[0];
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Sentry in the browser", () => {
  it("records a replay on an ordinary page", () => {
    expect(optionsAt("/athletes")?.integrations).toEqual([{ name: "Replay" }]);
  });

  it("records no replay on a page opened with a token in its address", () => {
    expect(optionsAt(SECRET_PATH)?.integrations).toEqual([]);
  });

  it("sends an error and a transaction without the token", async () => {
    const options = optionsAt("/athletes");
    const request = { url: `https://platform.example.test${SECRET_PATH}` };
    const error = await options?.beforeSend?.({ type: undefined, request: { ...request } }, {});
    const transaction = await options?.beforeSendTransaction?.(
      { type: "transaction", request: { ...request } },
      {},
    );

    expect(error?.request?.url).toMatch(/\/reset-password\/\[token\]$/);
    expect(transaction?.request?.url).toMatch(/\/reset-password\/\[token\]$/);
  });

  it("sends a span of its own without the token", () => {
    const span = optionsAt("/athletes")?.beforeSendSpan?.({
      span_id: "span",
      trace_id: "trace",
      start_timestamp: 0,
      data: { transaction: SECRET_PATH },
    });

    expect(span?.data).toEqual({ transaction: "/reset-password/[token]" });
  });
});
