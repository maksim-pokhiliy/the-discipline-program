import { createElement, type ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  SubscriptionInactiveError,
} from "@repo/errors";
import type * as Query from "@repo/query";

import { platformKeys } from "../api/keys";

const logSessionMock = vi.fn<() => Promise<never>>();
const logResultMock =
  vi.fn<(sessionId: string, data: unknown, idempotencyKey?: string) => Promise<never>>();
const notifyErrorMock = vi.fn<(error: unknown, fallback: string) => void>();

vi.mock("../api", () => ({
  api: {
    performedSessions: { create: () => logSessionMock() },
    benchmarkResults: {
      create: (sessionId: string, data: unknown, idempotencyKey?: string) =>
        logResultMock(sessionId, data, idempotencyKey),
    },
  },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("@repo/query", async (importOriginal) => {
  const actual = await importOriginal<typeof Query>();

  return {
    ...actual,
    notifyError: (error: unknown, fallback: string) => notifyErrorMock(error, fallback),
  };
});

const { useLogBenchmarkResult } = await import("./use-benchmark-results");
const { useCreatePerformedSession } = await import("./use-performed-sessions");

const SESSION_ID = "clz000000000000000000sess1";
const OTHER_SESSION_ID = "clz000000000000000000sess2";
const SCHEMA_ID = "clz000000000000000000sch1";

const buildRefusal = () =>
  new SubscriptionInactiveError("Not saved. Your subscription is inactive.", {
    sessionId: SESSION_ID,
  });

const createClient = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  queryClient.setQueryData(platformKeys.athleteSessionView.detail(SESSION_ID), {});
  queryClient.setQueryData(platformKeys.athleteSessionView.detail(OTHER_SESSION_ID), {});
  queryClient.setQueryData(platformKeys.planTimetable.data(), {});

  return queryClient;
};

const renderWithClient = <T>(useHook: () => T, queryClient: QueryClient) =>
  renderHook(useHook, {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children),
  });

const logSession = async (queryClient: QueryClient, error: Error): Promise<void> => {
  logSessionMock.mockRejectedValue(error);

  const { result } = renderWithClient(useCreatePerformedSession, queryClient);

  await act(async () => {
    await result.current
      .mutateAsync({ sessionId: SESSION_ID, performedAt: new Date("2026-06-18T12:00:00.000Z") })
      .catch(() => undefined);
  });
};

const logResult = async (queryClient: QueryClient, error: Error, times = 1): Promise<void> => {
  logResultMock.mockRejectedValue(error);

  const { result } = renderWithClient(useLogBenchmarkResult, queryClient);

  for (let attempt = 0; attempt < times; attempt += 1) {
    await act(async () => {
      await result.current
        .mutateAsync({
          sessionId: SESSION_ID,
          data: { plannedSchemaId: SCHEMA_ID, result: { type: "load", kg: 100 } },
        })
        .catch(() => undefined);
    });
  }
};

const staleQueries = (queryClient: QueryClient) => ({
  session: queryClient.getQueryState(platformKeys.athleteSessionView.detail(SESSION_ID))
    ?.isInvalidated,
  otherSession: queryClient.getQueryState(platformKeys.athleteSessionView.detail(OTHER_SESSION_ID))
    ?.isInvalidated,
  timetable: queryClient.getQueryState(platformKeys.planTimetable.data())?.isInvalidated,
});

const WRITES: [
  name: string,
  write: (queryClient: QueryClient, error: Error) => Promise<void>,
  fallback: string,
][] = [
  ["a performed session", logSession, "Failed to log session"],
  ["a benchmark result", logResult, "Failed to save result"],
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe.each(WRITES)("a failed write of %s", (_name, write, fallback) => {
  it("reports an inactive subscription and refreshes the session and the timetable", async () => {
    const queryClient = createClient();
    const error = buildRefusal();

    await write(queryClient, error);

    expect(notifyErrorMock.mock.calls).toEqual([[error, fallback]]);
    expect(staleQueries(queryClient)).toMatchObject({ session: true, timetable: true });
  });

  it("refreshes the other cached sessions as well after an inactive subscription", async () => {
    const queryClient = createClient();

    await write(queryClient, buildRefusal());

    expect(staleQueries(queryClient)).toEqual({
      session: true,
      otherSession: true,
      timetable: true,
    });
  });

  it.each([
    ["a missing session", new NotFoundError("Session not found")],
    ["a bad request", new BadRequestError("Invalid result")],
    ["another refusal", new ForbiddenError("Athlete access required")],
    ["a lost network", new TypeError("Failed to fetch")],
  ])("reports %s and refreshes nothing", async (_failure, error) => {
    const queryClient = createClient();

    await write(queryClient, error);

    expect(notifyErrorMock.mock.calls).toEqual([[error, fallback]]);
    expect(staleQueries(queryClient)).toEqual({
      session: false,
      otherSession: false,
      timetable: false,
    });
  });
});

describe("the idempotency key of a refused benchmark result", () => {
  it("is sent again with the next attempt", async () => {
    await logResult(createClient(), buildRefusal(), 2);

    const keys = logResultMock.mock.calls.map(([, , idempotencyKey]) => idempotencyKey);

    expect(keys).toEqual([expect.any(String), keys[0]]);
  });
});
