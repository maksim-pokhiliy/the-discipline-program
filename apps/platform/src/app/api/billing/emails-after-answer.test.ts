import type * as NextServer from "next/server";
import { type NextAuthOptions } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PaymentProcessingError } from "@repo/errors";

import { POST as postPurchase } from "@app/app/api/platform/athlete/purchases/route";
import { POST as postCancel } from "@app/app/api/platform/athlete/subscriptions/[subscriptionId]/cancel/route";
import { POST as postRetry } from "@app/app/api/platform/athlete/subscriptions/[subscriptionId]/retry/route";
import {
  ATHLETE_SESSION,
  installIdempotencyStore,
  installRateLimiter,
  postRequest,
  routeContext,
} from "@app/test/athlete-route";
import { ATHLETE_SUBSCRIPTION, ATHLETE_SUBSCRIPTION_AS_JSON } from "@app/test/athlete-subscription";

type Work = () => Promise<unknown>;

const { scheduled, start, cancel, retry, receive, sendSoon } = vi.hoisted(() => ({
  scheduled: [] as (() => unknown)[],
  start: vi.fn<Work>(),
  cancel: vi.fn<Work>(),
  retry: vi.fn<Work>(),
  receive: vi.fn<Work>(),
  sendSoon: vi.fn<Work>(),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServer>()),
  after: (task: () => unknown) => void scheduled.push(task),
}));
vi.mock("next-auth/next", () => ({ getServerSession: async () => ATHLETE_SESSION }));
vi.mock("@app/lib/server/auth", async () => {
  const { createAuthWrappers } = await import("@repo/api-routes/auth");
  const authOptions: NextAuthOptions = { providers: [] };

  return createAuthWrappers(authOptions);
});
vi.mock("@repo/api-server/billing", () => ({
  billingPurchaseApi: { start },
  billingSubscriptionApi: { cancel },
  billingRetryApi: { retry },
  billingWebhookApi: { receive },
  billingEmailApi: { sendSoon },
}));

import { POST as postWebhook } from "./monobank/webhook/route";

const SUBSCRIPTION_ID = ATHLETE_SUBSCRIPTION.id;
const PAGE = { pageUrl: null, expiresAt: null, alreadyPaid: [] };

const ROUTES = [
  {
    route: "a purchase",
    work: start,
    result: PAGE,
    post: () =>
      postPurchase(
        postRequest("/api/platform/athlete/purchases", {
          priceId: "clz00000000000000000prc1",
          autoRenew: false,
        }),
        routeContext(),
      ),
    answer: { status: 201, body: PAGE },
  },
  {
    route: "a cancel",
    work: cancel,
    result: ATHLETE_SUBSCRIPTION,
    post: () =>
      postCancel(
        postRequest(`/api/platform/athlete/subscriptions/${SUBSCRIPTION_ID}/cancel`),
        routeContext({ subscriptionId: SUBSCRIPTION_ID }),
      ),
    answer: { status: 200, body: ATHLETE_SUBSCRIPTION_AS_JSON },
  },
  {
    route: "a retry",
    work: retry,
    result: { outcome: "PAID" },
    post: () =>
      postRetry(
        postRequest(`/api/platform/athlete/subscriptions/${SUBSCRIPTION_ID}/retry`),
        routeContext({ subscriptionId: SUBSCRIPTION_ID }),
      ),
    answer: { status: 200, body: { outcome: "PAID" } },
  },
  {
    route: "a message of Monobank",
    work: receive,
    result: undefined,
    post: () =>
      postWebhook(
        postRequest("/api/billing/monobank/webhook", { invoiceId: "synthetic-invoice-0001" }),
        routeContext(),
      ),
    answer: { status: 200, body: { received: true } },
  },
];

const finishRequest = (): Promise<PromiseSettledResult<unknown>[]> =>
  Promise.allSettled(scheduled.map(async (task) => task()));

beforeEach(() => {
  scheduled.length = 0;
  sendSoon.mockReset().mockResolvedValue(undefined);
  installRateLimiter();
  installIdempotencyStore();

  for (const { work, result } of ROUTES) {
    work.mockReset().mockResolvedValue(result);
  }
});

describe("the emails that a request caused", () => {
  it.each(ROUTES)("are sent after the answer to $route, and may fail", async (request) => {
    const { post, answer } = request;

    sendSoon.mockRejectedValue(new Error("synthetic sending failure"));

    const response = await post();
    const sentBefore = sendSoon.mock.calls.length;

    await finishRequest();

    expect({ sentBefore, sentAfter: sendSoon.mock.calls.length }).toEqual({
      sentBefore: 0,
      sentAfter: 1,
    });
    expect({ status: response.status, body: await response.json() }).toEqual(answer);
  });

  it.each(ROUTES)("are sent after the refusal of $route as well", async ({ work, post }) => {
    work.mockRejectedValue(new PaymentProcessingError());

    const response = await post();
    const sentBefore = sendSoon.mock.calls.length;

    await finishRequest();

    expect({ sentBefore, sentAfter: sendSoon.mock.calls.length }).toEqual({
      sentBefore: 0,
      sentAfter: 1,
    });
    expect(response.status).toBe(409);
  });
});
