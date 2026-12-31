import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  answerOf,
  installNetwork,
  noAnswer,
  noNetwork,
  SIGN_IN,
  wrongCredentials,
} from "@app/test/auth-network";
import { submitForm } from "@app/test/fill-form";
import { strangersOn } from "@app/test/shown-words";
import { resetSignInMocks, router, TOKEN, validateInvite } from "@app/test/sign-in-mocks";
import { EMAIL, NAME, openView, show } from "@app/test/sign-in-pages";

import InvitePage from "./page";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);

const CONSUME = `/api/invite/${TOKEN}/consume`;
const PASSWORD = "synthetic-password-1";
const TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const NOW = new Date("2027-01-15T10:00:00.000Z");
const HOUR_MS = 60 * 60 * 1000;
const PATIENCE_MS = 10_000;
const MOMENT_MS = 500;

const consumed = answerOf(200, { email: EMAIL, redirectTo: "/athlete" });
const failed = answerOf(500, {
  error: { code: "INTERNAL_SERVER_ERROR", message: "Server words about a failure" },
});

const WORDS = {
  uk: {
    named: "Привіт, Марта",
    unnamed: "Привіт",
    line: "Встанови пароль, щоб активувати акаунт.",
    timezone: `Часовий пояс: ${TIMEZONE}. Його можна змінити пізніше в налаштуваннях.`,
    submit: "Встановити пароль і продовжити",
    submitting: "Встановлюємо пароль…",
    gone: "Це посилання вже не діє",
    failed: "Не вдалося встановити пароль. Спробуй ще раз.",
    unexpected: "Щось пішло не так. Спробуй ще раз.",
    welcome: "Вітаємо в The Discipline Program",
    passwordSet: "Пароль встановлено. Увійди, щоб продовжити.",
  },
  en: {
    named: "Welcome, Марта",
    unnamed: "Welcome",
    line: "Set your password to activate your account.",
    timezone: `Timezone: ${TIMEZONE} — you can change it later in settings`,
    submit: "Set password and continue",
    submitting: "Setting password...",
    gone: "This invite link is no longer valid",
    failed: "Could not complete your invite. Please try again.",
    unexpected: "An unexpected error occurred. Please try again.",
    welcome: "Welcome to The Discipline Program",
    passwordSet: "Password set. Please sign in to continue.",
  },
};

const openInvitation = async (
  language: string,
  recipientName: string | null,
  expiresAt = new Date(Date.now() + HOUR_MS),
) => {
  validateInvite.mockResolvedValue({ email: EMAIL, recipientName, expiresAt });

  return show(
    await InvitePage({
      params: Promise.resolve({ token: TOKEN }),
      searchParams: Promise.resolve({ lang: language }),
    }),
  );
};

beforeEach(() => {
  resetSignInMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(["uk", "en"] as const)("the page of an invitation in %s", (language) => {
  const words = WORDS[language];
  const open = () => openView("the invitation", { lang: language });
  const strangers = (page: Element) => strangersOn(page, language, [NAME, TIMEZONE]);
  const passwords = [PASSWORD, PASSWORD];

  it("greets by the name and tells the time zone of the browser", async () => {
    installNetwork();

    const { container } = await open();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(words.named);
    expect(screen.getByText(words.line)).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription(words.timezone);
    expect(screen.getByRole("button", { name: words.submit })).toBeEnabled();
    expect(strangers(container)).toEqual([]);
  });

  it("greets without a name when there is none, and keeps the address out of it", async () => {
    installNetwork();

    const { container } = await openInvitation(language, null);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(words.unnamed);
    expect(screen.getByLabelText("Email")).toHaveValue(EMAIL);
    expect(strangers(container)).toEqual([]);
  });

  it("is busy while the password is being set", async () => {
    const { askedOf } = installNetwork({ [CONSUME]: noAnswer });
    const { container } = await open();

    submitForm(container, { passwords });

    expect(await screen.findByRole("button", { name: words.submitting })).toBeDisabled();
    expect(strangers(container)).toEqual([]);
    await waitFor(() =>
      expect(askedOf(CONSUME)).toEqual([
        { method: "POST", path: CONSUME, body: { password: PASSWORD, timezone: TIMEZONE } },
      ]),
    );
  });

  it("welcomes and leads on when the password is set", async () => {
    installNetwork({ [CONSUME]: consumed });

    const { container } = await open();

    submitForm(container, { passwords });

    expect(await screen.findByText(words.welcome)).toBeInTheDocument();
    expect(strangers(container)).toEqual([]);
    expect(router.replace.mock.calls).toEqual([["/athlete"]]);
  });

  it("asks to sign in when the password is set and the sign-in did not work", async () => {
    installNetwork({ [CONSUME]: consumed, [SIGN_IN]: wrongCredentials });

    const { container } = await open();

    submitForm(container, { passwords });

    expect(await screen.findByText(words.passwordSet)).toBeInTheDocument();
    expect(strangers(container)).toEqual([]);
    expect(router.replace.mock.calls).toEqual([["/login?email=anna%40orders.test"]]);
  });

  it("tells that the link is dead and reads the page again", async () => {
    installNetwork({
      [CONSUME]: answerOf(410, { error: { code: "GONE", message: "Server words" } }),
    });

    const { container } = await open();

    submitForm(container, { passwords });

    expect(await screen.findByText(words.gone)).toBeInTheDocument();
    expect(strangers(container)).toEqual([]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it.each([
    ["the server fails", failed, words.failed],
    ["too many tries were made", answerOf(429, { error: {} }), words.failed],
    ["there is no network", noNetwork, words.unexpected],
    ["the answer is malformed", answerOf(200, { redirectTo: 1 }), words.unexpected],
  ])("tells of it in our words when %s", async (_name, answer, text) => {
    installNetwork({ [CONSUME]: answer });

    const { container } = await open();

    submitForm(container, { passwords });

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(strangers(container)).toEqual([]);
    expect(await screen.findByRole("button", { name: words.submit })).toBeEnabled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("gives up after ten seconds without an answer", async () => {
    installNetwork({ [CONSUME]: noAnswer });
    vi.useFakeTimers();

    const { container } = await open();

    submitForm(container, { passwords });
    await act(() => vi.advanceTimersByTimeAsync(PATIENCE_MS - MOMENT_MS));

    expect(screen.queryByText(words.unexpected)).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(2 * MOMENT_MS));

    expect(screen.getByText(words.unexpected)).toBeInTheDocument();
    expect(strangers(container)).toEqual([]);
  });
});

const HOURS_LEFT: [hours: number, ukrainian: string, english: string][] = [
  [-1, "Посилання скоро перестане діяти.", "This invite expires soon."],
  [0, "Посилання скоро перестане діяти.", "This invite expires soon."],
  [0.5, "Посилання діє ще 1 годину.", "This invite expires in 1 hour."],
  [1.5, "Посилання діє ще 2 години.", "This invite expires in 2 hours."],
  [5, "Посилання діє ще 5 годин.", "This invite expires in 5 hours."],
  [21, "Посилання діє ще 21 годину.", "This invite expires in 21 hours."],
  [23, "Посилання діє ще 23 години.", "This invite expires in 23 hours."],
  [23.5, "Посилання діє ще 1 день.", "This invite expires in 1 day."],
  [24, "Посилання діє ще 1 день.", "This invite expires in 1 day."],
  [24.5, "Посилання діє ще 2 дні.", "This invite expires in 2 days."],
  [72, "Посилання діє ще 3 дні.", "This invite expires in 3 days."],
  [97, "Посилання діє ще 5 днів.", "This invite expires in 5 days."],
];

describe("the rest of the life of a link", () => {
  beforeEach(() => {
    installNetwork();
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  });

  it.each(HOURS_LEFT)("with %d hours left is told in Ukrainian", async (hours, ukrainian) => {
    await openInvitation("uk", NAME, new Date(NOW.getTime() + hours * HOUR_MS));

    expect(screen.getByText(ukrainian)).toBeInTheDocument();
  });

  it.each(HOURS_LEFT)("with %d hours left is told in English", async (hours, _uk, english) => {
    await openInvitation("en", NAME, new Date(NOW.getTime() + hours * HOUR_MS));

    expect(screen.getByText(english)).toBeInTheDocument();
  });
});
