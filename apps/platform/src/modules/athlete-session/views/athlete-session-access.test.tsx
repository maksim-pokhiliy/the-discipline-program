import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";
import {
  type ClosedSessionDetailView,
  type OpenSessionDetailView,
  type SessionDetailResponse,
} from "@repo/contracts/lms/session-detail";
import { SubscriptionInactiveError } from "@repo/errors";

import { render } from "@app/test/render";

const SESSION_ID = "clz000000000000000000sess1";
const SCHEMA_ID = "clz000000000000000000sch1";
const SESSION_PATH = `/api/platform/athlete/sessions/${SESSION_ID}`;
const RESULT_PATH = `${SESSION_PATH}/result`;
const PERFORMED_PATH = "/api/platform/athlete/performed-sessions";

const PLAN_ID = "clz000000000000000000pln1";
const PLAN_TITLE = "Performance RX";
const BLOCK_LABEL = "Metcon";
const REFUSAL = "Not saved. Your subscription is inactive.";
const WALL_TITLE = "Subscription inactive";
const NOTE = "Felt heavy today";

const readSessionMock = vi.fn<() => Promise<SessionDetailResponse>>();
const writeMock = vi.fn<(path: string, data: unknown) => Promise<unknown>>();
const toastSuccessMock = vi.fn<(message: string) => void>();
const toastErrorMock = vi.fn<(message: string) => void>();

vi.mock("@app/lib/api/client", () => ({
  browserApiClient: {
    request: (path: string, method = "GET", data?: unknown): Promise<unknown> => {
      if (method === "POST") {
        return writeMock(path, data);
      }

      return path === SESSION_PATH
        ? readSessionMock()
        : Promise.reject(new Error(`unexpected read of ${path}`));
    },
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: (message: string) => toastSuccessMock(message),
    error: (message: string) => toastErrorMock(message),
  },
}));

const { AthleteSessionView } = await import("./athlete-session-view");

const closedSession: ClosedSessionDetailView = {
  access: EnrollmentAccess.CLOSED,
  planId: PLAN_ID,
  planTitle: PLAN_TITLE,
};

const openSession: OpenSessionDetailView = {
  access: EnrollmentAccess.OPEN,
  session: {
    sessionId: SESSION_ID,
    planTitle: PLAN_TITLE,
    position: "Week 3 · Day 4",
    title: "Cindy Day",
    dayOfWeek: "THURSDAY",
    dayOfMonth: 18,
    summary: "1 block · 1 benchmark",
    done: false,
    completedAt: null,
  },
  blocks: [
    {
      blockId: "clz0000000000000000000blk1",
      label: BLOCK_LABEL,
      intensity: null,
      note: null,
      items: [
        {
          kind: "schema",
          schema: {
            schemaId: SCHEMA_ID,
            header: "Cindy",
            composition: { benchmark: { resultType: "rounds_reps" } },
            label: null,
            isBenchmark: true,
            resultType: "rounds_reps",
            intensity: null,
            existingResult: null,
            items: [],
          },
        },
      ],
    },
  ],
};

const refusal = () => new SubscriptionInactiveError(REFUSAL, { sessionId: SESSION_ID });

const renderSession = async (): Promise<void> => {
  render(<AthleteSessionView sessionId={SESSION_ID} />);

  await screen.findByText(BLOCK_LABEL);
};

const openCompletionSheet = (): void => {
  const barButton = screen
    .getAllByRole("button", { name: "Mark Completed" })
    .find((button) => button.closest("aside") === null);

  if (barButton === undefined) {
    throw new Error("expected a completion button outside the rail");
  }

  fireEvent.click(barButton);
};

const confirmWithNote = (): void => {
  openCompletionSheet();

  expect(screen.getByText("Log this session")).toBeInTheDocument();

  fireEvent.change(screen.getByRole("textbox", { name: "Note (optional)" }), {
    target: { value: NOTE },
  });
  fireEvent.click(screen.getByRole("button", { name: "Mark Completed" }));
};

const saveRounds = (): void => {
  fireEvent.click(screen.getByRole("button", { name: "Log your result" }));
  fireEvent.change(screen.getByLabelText("Rounds"), { target: { value: "12" } });
  fireEvent.change(screen.getByLabelText("Reps"), { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "Save result" }));
};

const expectNoProgram = (): void => {
  expect(screen.queryByText(BLOCK_LABEL)).toBeNull();
  expect(screen.queryByText("Mark Completed")).toBeNull();
  expect(screen.queryByText("Log your result")).toBeNull();
  expect(screen.queryByText("Save result")).toBeNull();
  expect(screen.queryByText("Log this session")).toBeNull();
  expect(screen.queryByText("Completion")).toBeNull();
  expect(screen.queryByLabelText("Note (optional)")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe("AthleteSessionView on a closed session", () => {
  it("shows the plan, the way back and the wall in place of the program", async () => {
    readSessionMock.mockResolvedValue(closedSession);

    render(<AthleteSessionView sessionId={SESSION_ID} />);

    expect(await screen.findByRole("heading", { name: WALL_TITLE })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: PLAN_TITLE })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go back" })).toHaveAttribute("href", "/athlete");
    expectNoProgram();
  });
});

describe("AthleteSessionView when the subscription ends under an open page", () => {
  it.each([
    ["a performed session", confirmWithNote],
    ["a benchmark result", saveRounds],
  ])("puts the wall in place of the program after %s is refused", async (_name, write) => {
    readSessionMock.mockResolvedValueOnce(openSession).mockResolvedValue(closedSession);
    writeMock.mockRejectedValue(refusal());

    await renderSession();
    write();

    expect(await screen.findByRole("heading", { name: WALL_TITLE })).toBeInTheDocument();
    expect(toastErrorMock.mock.calls).toEqual([[REFUSAL]]);
    await waitFor(expectNoProgram);
  });

  it.each([
    ["a performed session", confirmWithNote],
    ["a benchmark result", saveRounds],
  ])("shows no program when the refresh fails after %s is refused", async (_name, write) => {
    readSessionMock
      .mockResolvedValueOnce(openSession)
      .mockRejectedValue(new TypeError("Failed to fetch"));
    writeMock.mockRejectedValue(refusal());

    await renderSession();
    write();

    expect(await screen.findByText("Failed to load data")).toBeInTheDocument();
    await waitFor(expectNoProgram);
  });
});

describe("AthleteSessionView on an open session", () => {
  it("logs the session with its note", async () => {
    readSessionMock.mockResolvedValue(openSession);
    writeMock.mockResolvedValue({});

    await renderSession();
    confirmWithNote();

    await waitFor(() => expect(toastSuccessMock).toHaveBeenCalledWith("Session logged"));
    expect(writeMock.mock.calls).toEqual([
      [
        PERFORMED_PATH,
        { sessionId: SESSION_ID, performedAt: expect.any(Date), athleteNotes: NOTE },
      ],
    ]);
    expect(screen.getByText(BLOCK_LABEL)).toBeInTheDocument();
    expect(screen.queryByText(WALL_TITLE)).toBeNull();
  });

  it("logs a benchmark result", async () => {
    readSessionMock.mockResolvedValue(openSession);
    writeMock.mockResolvedValue({});

    await renderSession();
    saveRounds();

    await waitFor(() => expect(toastSuccessMock).toHaveBeenCalledWith("Result saved"));
    expect(writeMock.mock.calls).toEqual([
      [
        RESULT_PATH,
        { plannedSchemaId: SCHEMA_ID, result: { type: "rounds_reps", rounds: 12, reps: 3 } },
      ],
    ]);
    expect(screen.getByText(BLOCK_LABEL)).toBeInTheDocument();
  });
});
