import * as Sentry from "@sentry/nextjs";
import { afterAll, describe, expect, it, vi } from "vitest";

import { initSentryServer } from "./server-init";

vi.mock("@sentry/nextjs", () => ({ init: vi.fn() }));

const ORIGIN = "https://platform.example.test";
const WEBHOOK_ADDRESS = `${ORIGIN}/api/billing/monobank/webhook`;
const OTHER_ADDRESS = `${ORIGIN}/api/control/orders`;
const QUERY = "?probe=synthetic&next=/a?b";

afterAll(() => {
  vi.unstubAllEnvs();
});

const urlAfterCleaning = async (url: string): Promise<string | undefined> => {
  vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://publickey@sentry.example.test/1");
  initSentryServer();

  const options = vi.mocked(Sentry.init).mock.lastCall?.[0];
  const event = await options?.beforeSend?.({ type: undefined, request: { url } }, {});

  return event?.request?.url;
};

describe("the address of a request in an event for Sentry", () => {
  it.each([
    ["loses its query at the webhook", `${WEBHOOK_ADDRESS}${QUERY}`, WEBHOOK_ADDRESS],
    ["stays whole at the webhook without a query", WEBHOOK_ADDRESS, WEBHOOK_ADDRESS],
    ["keeps its query elsewhere", `${OTHER_ADDRESS}${QUERY}`, `${OTHER_ADDRESS}${QUERY}`],
  ])("%s", async (_name, url, expected) => {
    expect(await urlAfterCleaning(url)).toBe(expected);
  });
});
