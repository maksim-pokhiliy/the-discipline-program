import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerOf, installNetwork, noAnswer, noNetwork } from "@app/test/auth-network";
import { strangersOn } from "@app/test/shown-words";
import { resetSignInMocks, router, TOKEN } from "@app/test/sign-in-mocks";
import { openView } from "@app/test/sign-in-pages";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);

const LETTER = `/api/invite/${TOKEN}/letter`;
const PATIENCE_MS = 10_000;
const MOMENT_MS = 500;

const sent = answerOf(200, { outcome: "SENT" });
const gone = answerOf(410, { error: { code: "GONE", message: "Server words" } });
const tooMany = answerOf(429, { error: { code: "TOO_MANY_REQUESTS", message: "Server words" } });
const failed = answerOf(500, { error: { code: "INTERNAL_SERVER_ERROR", message: "Server words" } });

const WORDS = {
  uk: {
    title: "Це посилання вже не діє",
    line: "Можливо, його строк минув або вже прийшов новіший лист.",
    text: "Ми можемо надіслати новий лист із посиланням, щоб встановити пароль.",
    send: "Надіслати новий лист",
    sending: "Надсилаємо…",
    sentTitle: "Перевір пошту",
    sentLine: "Новий лист уже в дорозі.",
    sentText:
      "Відкрий посилання з листа і встанови пароль. Якщо листа немає, зазирни в папку «Спам».",
    toLogin: "Перейти до входу",
    gone: "За цим посиланням ми не можемо надіслати новий лист.",
    tooMany: "За останні 24 години ми надіслали три листи. Відкрий найновіший або спробуй пізніше.",
    failed: "Не вдалося надіслати лист. Спробуй ще раз.",
    invalidTitle: "Запрошення вже не діє",
    invalidLine: "Можливо, строк посилання минув або ним уже скористалися.",
    invalidText: "Попроси тренера надіслати нове запрошення.",
    otherLanguage: { name: "English", href: "?from=letter&lang=en" },
  },
  en: {
    title: "This link no longer works",
    line: "It may have expired, or a newer letter has replaced it.",
    text: "We can send you a new letter with a link to set your password.",
    send: "Send a new letter",
    sending: "Sending...",
    sentTitle: "Check your inbox",
    sentLine: "A new letter is on its way.",
    sentText:
      "Open the link in it to set your password. If the letter does not come, look in your spam folder.",
    toLogin: "Go to login",
    gone: "This link cannot bring a new letter.",
    tooMany:
      "Three letters were sent in the last 24 hours. Use the newest one, or try again later.",
    failed: "Could not send the letter. Please try again.",
    invalidTitle: "Invite no longer valid",
    invalidLine: "This invite link may have expired or already been used.",
    invalidText: "Please contact your coach to request a new invite.",
    otherLanguage: { name: "Українська", href: "?from=letter&lang=uk" },
  },
};

const pressTheButton = (): void => {
  fireEvent.click(screen.getByRole("button"));
};

beforeEach(() => {
  resetSignInMocks();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each(["uk", "en"] as const)("the page of a dead link in %s", (language) => {
  const words = WORDS[language];
  const open = () =>
    openView("the dead link with a new letter", { from: "letter", lang: language });

  it("tells what has happened and offers a new letter", async () => {
    const { asked } = installNetwork();
    const { container } = await open();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(words.title);
    expect(screen.getByText(words.line)).toBeInTheDocument();
    expect(screen.getByText(words.text)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: words.send })).toBeEnabled();
    expect(strangersOn(container, language)).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("is busy while the letter is asked for", async () => {
    installNetwork({ [LETTER]: noAnswer });

    const { container } = await open();

    pressTheButton();

    expect(await screen.findByRole("button", { name: words.sending })).toBeDisabled();
    expect(strangersOn(container, language)).toEqual([]);
  });

  it("announces that the letter was sent", async () => {
    const { asked } = installNetwork({ [LETTER]: sent });
    const { container } = await open();

    pressTheButton();

    const heading = await screen.findByRole("heading", { level: 1, name: words.sentTitle });
    const announced = heading.closest("[aria-live]");

    expect(announced).toHaveAttribute("aria-live", "polite");
    expect(announced).toContainElement(screen.getByText(words.sentLine));
    expect(announced).toContainElement(screen.getByText(words.sentText));
    expect(screen.getByRole("link", { name: words.toLogin })).toHaveAttribute("href", "/login");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(strangersOn(container, language)).toEqual([]);
    expect(asked.map(({ method, path }) => `${method} ${path}`)).toEqual([`POST ${LETTER}`]);
  });

  it("turns into the page of a dead invitation when the link can bring no letter", async () => {
    installNetwork({ [LETTER]: gone });

    const { container } = await open();

    pressTheButton();

    expect(await screen.findByText(words.gone)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(words.invalidTitle);
    expect(screen.getByText(words.invalidLine)).toBeInTheDocument();
    expect(screen.getByText(words.invalidText)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(strangersOn(container, language)).toEqual([]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["three letters were sent", tooMany, words.tooMany],
    ["the server fails", failed, words.failed],
    ["there is no network", noNetwork, words.failed],
  ])("tells of it in our words when %s", async (_name, answer, text) => {
    installNetwork({ [LETTER]: answer });

    const { container } = await open();

    pressTheButton();

    expect(await screen.findByText(text)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: words.send })).toBeEnabled());
    expect(strangersOn(container, language)).toEqual([]);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("gives up after ten seconds without an answer", async () => {
    installNetwork({ [LETTER]: noAnswer });
    vi.useFakeTimers();

    const { container } = await open();

    pressTheButton();
    await act(() => vi.advanceTimersByTimeAsync(PATIENCE_MS - MOMENT_MS));

    expect(screen.queryByText(words.failed)).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(2 * MOMENT_MS));

    expect(screen.getByText(words.failed)).toBeInTheDocument();
    expect(strangersOn(container, language)).toEqual([]);
  });

  it.each([
    ["the letter was sent", sent, words.sentTitle],
    ["the link turned out to be dead for good", gone, words.invalidTitle],
  ])("still offers the other language after %s", async (_name, answer, title) => {
    installNetwork({ [LETTER]: answer });

    const { name, href } = words.otherLanguage;

    await open();
    pressTheButton();
    await waitFor(() => expect(screen.getByRole("link", { name })).toHaveAttribute("href", href));

    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
  });
});

describe.each(["uk", "en"] as const)("the page of a dead invitation in %s", (language) => {
  const words = WORDS[language];

  it("leads to the coach and to the sign-in", async () => {
    installNetwork();

    const { container } = await openView("the dead invitation", { lang: language });

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(words.invalidTitle);
    expect(screen.getByText(words.invalidLine)).toBeInTheDocument();
    expect(screen.getByText(words.invalidText)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: words.toLogin })).toHaveAttribute("href", "/login");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(strangersOn(container, language)).toEqual([]);
  });
});
