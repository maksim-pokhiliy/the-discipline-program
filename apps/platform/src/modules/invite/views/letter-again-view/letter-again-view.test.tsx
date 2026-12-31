import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { en } from "@app/lib/words/en";
import { render } from "@app/test/render";

const { refresh, toastError } = vi.hoisted(() => ({
  refresh: vi.fn<() => void>(),
  toastError: vi.fn<(text: string) => void>(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("sonner", () => ({
  toast: { error: toastError, success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

import { LetterAgainView } from "./index";

const TOKEN = "synthetic-token-of-a-dead-link-0123456789-a";
const ENGLISH_PAGE = {
  language: { code: "en", tag: en.tag },
  languages: [],
  words: en.words,
};
const TITLE_AFTER = "Check your inbox";
const BUTTON = "Send a new letter";
const BUSY_BUTTON = "Sending...";

const fetchSpy = vi.fn<typeof fetch>();

const answerOf = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const press = (): void => {
  fireEvent.click(screen.getByRole("button", { name: BUTTON }));
};

const requestsSent = () =>
  fetchSpy.mock.calls.map(([input, init]) => {
    const { method, url } = new Request(
      input instanceof Request ? input : new URL(String(input), window.location.origin),
      init,
    );

    return `${method} ${new URL(url).pathname}`;
  });

beforeEach(() => {
  refresh.mockReset();
  toastError.mockReset();
  fetchSpy.mockReset().mockImplementation(async () => answerOf(200, { outcome: "SENT" }));
  vi.stubGlobal("fetch", fetchSpy);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the page of a dead link", () => {
  it("says what has happened and offers a new letter", () => {
    render(<LetterAgainView token={TOKEN} {...ENGLISH_PAGE} />);

    expect(
      screen.getByRole("heading", { level: 1, name: "This link no longer works" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("It may have expired, or a newer letter has replaced it."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("We can send you a new letter with a link to set your password."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: BUTTON })).toBeEnabled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sends one letter by one press and says to look in the inbox", async () => {
    render(<LetterAgainView token={TOKEN} {...ENGLISH_PAGE} />);
    press();

    expect(await screen.findByRole("heading", { name: TITLE_AFTER })).toBeInTheDocument();
    expect(screen.getByText("A new letter is on its way.")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Open the link in it to set your password. If the letter does not come, look in your spam folder.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to login" })).toHaveAttribute("href", "/login");
    expect(screen.queryByRole("button", { name: BUTTON })).not.toBeInTheDocument();
    expect(screen.queryByText("This link no longer works")).not.toBeInTheDocument();
    expect(requestsSent()).toEqual([`POST /api/invite/${TOKEN}/letter`]);
    expect(toastError).not.toHaveBeenCalled();
  });

  it("is busy while the letter is asked for, so that two quick presses ask once", async () => {
    let answer: (response: Response) => void = () => undefined;

    fetchSpy.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    render(<LetterAgainView token={TOKEN} {...ENGLISH_PAGE} />);

    const button = screen.getByRole("button", { name: BUTTON });

    fireEvent.click(button);
    fireEvent.click(button);

    expect(await screen.findByRole("button", { name: BUSY_BUTTON })).toBeDisabled();

    await act(async () => {
      answer(answerOf(200, { outcome: "SENT" }));
    });

    expect(await screen.findByRole("heading", { name: TITLE_AFTER })).toBeInTheDocument();
    expect(requestsSent()).toHaveLength(1);
  });
});

const TOO_MANY =
  "Three letters were sent in the last 24 hours. Use the newest one, or try again later.";
const FAILED = "Could not send the letter. Please try again.";

const FAILURES: [name: string, answer: () => Promise<Response>, text: string][] = [
  [
    "the letters of the day are used up",
    async () => answerOf(429, { error: { code: "TOO_MANY_REQUESTS", message: "Too many" } }),
    TOO_MANY,
  ],
  [
    "the server fails",
    async () => answerOf(500, { error: { code: "INTERNAL_SERVER_ERROR", message: "Failure" } }),
    FAILED,
  ],
  ["the connection is lost", () => Promise.reject(new TypeError("Failed to fetch")), FAILED],
];

describe("a letter that was not sent", () => {
  it.each(FAILURES)("is told of, and the button stays usable, when %s", async (...failure) => {
    const [, answer, text] = failure;

    fetchSpy.mockImplementation(answer);
    render(<LetterAgainView token={TOKEN} {...ENGLISH_PAGE} />);
    press();

    await waitFor(() => expect(toastError.mock.calls.map(([told]) => told)).toEqual([text]));
    expect(await screen.findByRole("button", { name: BUTTON })).toBeEnabled();
    expect(screen.queryByText(TITLE_AFTER)).not.toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
    expect(requestsSent()).toHaveLength(1);
  });

  it("is told of and the page is read again when the link can bring none any more", async () => {
    fetchSpy.mockImplementation(async () =>
      answerOf(410, { error: { code: "GONE", message: "This invite link is no longer valid" } }),
    );
    render(<LetterAgainView token={TOKEN} {...ENGLISH_PAGE} />);
    press();

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(toastError.mock.calls.map(([told]) => told)).toEqual([
      "This link cannot bring a new letter.",
    ]);
    expect(screen.queryByText(TITLE_AFTER)).not.toBeInTheDocument();
  });
});
