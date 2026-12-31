import type * as NextServer from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type RouteHandler } from "@repo/api-routes";

import { installIdempotencyStore, installRateLimiter } from "@app/test/athlete-route";
import { EMAIL, ORDERS_PATH, postFrom, SECRET, START_BODY } from "@app/test/order-routes";

type Work = (input: unknown) => Promise<unknown>;

const { baseEnv, scheduled, work, sendSoon } = vi.hoisted(() => ({
  baseEnv: {
    NODE_ENV: "test",
    NEXT_PUBLIC_MARKETING_URL: "https://site.example.test",
    NEXT_PUBLIC_PLATFORM_URL: "https://platform.example.test",
    NEXT_PUBLIC_APP_URL: "https://platform.example.test",
  },
  scheduled: [] as (() => unknown)[],
  work: {
    start: vi.fn<Work>(),
    readStatus: vi.fn<Work>(),
    askBank: vi.fn<Work>(),
    fixEmail: vi.fn<Work>(),
    sendLetter: vi.fn<Work>(),
  },
  sendSoon: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServer>()),
  after: (task: () => unknown) => void scheduled.push(task),
}));
vi.mock("@repo/env/base", () => ({ baseEnv }));
vi.mock("@repo/api-server/billing", () => ({
  billingOrderApi: work,
  billingEmailApi: { sendSoon },
}));

import * as emailRoute from "./email/route";
import * as letterRoute from "./letter/route";
import * as startRoute from "./route";
import * as statusRoute from "./status/route";

const CHECKING = { state: "CHECKING", locale: "uk" };

const SENDING: { name: string; post: RouteHandler; path: string; body: Record<string, unknown> }[] =
  [
    { name: "the start", post: startRoute.POST, path: ORDERS_PATH, body: START_BODY },
    {
      name: "another address",
      post: emailRoute.POST,
      path: `${ORDERS_PATH}/email`,
      body: { secret: SECRET, email: EMAIL },
    },
    {
      name: "the letter",
      post: letterRoute.POST,
      path: `${ORDERS_PATH}/letter`,
      body: { secret: SECRET },
    },
  ];

const finishRequest = (): Promise<PromiseSettledResult<unknown>[]> =>
  Promise.allSettled(scheduled.map(async (task) => task()));

const askStatus = () => postFrom(statusRoute.POST, `${ORDERS_PATH}/status`, { secret: SECRET });

beforeEach(() => {
  scheduled.length = 0;
  installRateLimiter();
  installIdempotencyStore();
  sendSoon.mockReset().mockResolvedValue(undefined);
  work.start.mockReset().mockResolvedValue({ outcome: "SET_PASSWORD" });
  work.readStatus.mockReset().mockResolvedValue(CHECKING);
  work.askBank.mockReset().mockResolvedValue(undefined);
  work.fixEmail.mockReset().mockResolvedValue({ outcome: "FIXED", email: EMAIL });
  work.sendLetter.mockReset().mockResolvedValue({ outcome: "SENT" });
});

describe("the letters that a request has brought", () => {
  it.each(SENDING)("leave after the answer, and may fail: $name", async ({ post, path, body }) => {
    sendSoon.mockRejectedValue(new Error("synthetic sending failure"));

    const response = await postFrom(post, path, body);
    const sentBefore = sendSoon.mock.calls.length;

    await finishRequest();

    expect({ sentBefore, sentAfter: sendSoon.mock.calls.length }).toEqual({
      sentBefore: 0,
      sentAfter: 1,
    });
    expect(response.status).toBe(200);
    expect(work.askBank).not.toHaveBeenCalled();
  });
});

describe("the question to the bank", () => {
  it("is asked after the answer of the status, and the letters leave when it is over", async () => {
    const order: string[] = [];

    work.askBank.mockImplementation(async () => {
      order.push("the question starts");
      await new Promise((resolve) => setTimeout(resolve, 20));
      order.push("the question ends");
    });
    sendSoon.mockImplementation(async () => void order.push("the letters"));

    const response = await askStatus();

    order.push("the answer");
    await finishRequest();

    expect(order).toEqual([
      "the answer",
      "the question starts",
      "the question ends",
      "the letters",
    ]);
    expect(await response.json()).toEqual(CHECKING);
    expect(work.askBank).toHaveBeenCalledExactlyOnceWith(SECRET);
  });

  it("does not hold the answer when the bank is silent", async () => {
    work.askBank.mockReturnValue(new Promise(() => undefined));

    const response = await askStatus();

    void finishRequest();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(CHECKING);
    expect(work.askBank).toHaveBeenCalledTimes(1);
  });
});
