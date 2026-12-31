import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerOf, installNetwork, noAnswer, noNetwork } from "@app/test/auth-network";
import { submitForm } from "@app/test/fill-form";
import { strangersOn } from "@app/test/shown-words";
import { resetSignInMocks, router, TOKEN } from "@app/test/sign-in-mocks";
import { EMAIL, openView } from "@app/test/sign-in-pages";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);

const CONSUME = `/api/auth/password-reset/${TOKEN}/consume`;
const PASSWORD = "synthetic-password-1";
const PATIENCE_MS = 10_000;
const MOMENT_MS = 500;

const WORDS = {
  uk: {
    title: "Новий пароль",
    line: "Придумай новий пароль для входу.",
    submit: "Оновити пароль",
    submitting: "Оновлюємо пароль…",
    gone: "Це посилання вже не діє",
    failed: "Не вдалося оновити пароль. Спробуй ще раз.",
    updated: "Пароль оновлено. Увійди з новим паролем.",
    unexpected: "Щось пішло не так. Спробуй ще раз.",
    invalidTitle: "Посилання вже не діє",
    invalidLine: "Можливо, строк посилання минув або ним уже скористалися.",
    invalidText: "Попроси нове посилання, і ми надішлемо ще один лист.",
    requestNew: "Отримати нове посилання",
    toLogin: "Повернутися до входу",
  },
  en: {
    title: "Reset your password",
    line: "Choose a new password for your account.",
    submit: "Update password",
    submitting: "Updating password...",
    gone: "This password reset link is no longer valid",
    failed: "Could not reset your password. Please try again.",
    updated: "Password updated. Please sign in with your new password.",
    unexpected: "An unexpected error occurred. Please try again.",
    invalidTitle: "Reset link no longer valid",
    invalidLine: "This password reset link may have expired or already been used.",
    invalidText: "Request a new link from the forgot-password page.",
    requestNew: "Request a new link",
    toLogin: "Back to login",
  },
};

beforeEach(() => {
  resetSignInMocks();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each(["uk", "en"] as const)("the page of a reset in %s", (language) => {
  const words = WORDS[language];
  const open = () => openView("the reset", { lang: language });
  const passwords = [PASSWORD, PASSWORD];

  it("asks for a new password", async () => {
    installNetwork();

    const { container } = await open();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(words.title);
    expect(screen.getByText(words.line)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: words.submit })).toBeEnabled();
    expect(strangersOn(container, language)).toEqual([]);
  });

  it("is busy while the password is being updated", async () => {
    const { askedOf } = installNetwork({ [CONSUME]: noAnswer });
    const { container } = await open();

    submitForm(container, { passwords });

    expect(await screen.findByRole("button", { name: words.submitting })).toBeDisabled();
    expect(strangersOn(container, language)).toEqual([]);
    await waitFor(() =>
      expect(askedOf(CONSUME)).toEqual([
        { method: "POST", path: CONSUME, body: { password: PASSWORD } },
      ]),
    );
  });

  it("leads to the sign-in when the password is updated", async () => {
    installNetwork({ [CONSUME]: answerOf(200, { email: EMAIL, redirectTo: "/login" }) });

    const { container } = await open();

    submitForm(container, { passwords });

    expect(await screen.findByText(words.updated)).toBeInTheDocument();
    expect(strangersOn(container, language)).toEqual([]);
    expect(router.replace.mock.calls).toEqual([["/login?email=anna%40orders.test"]]);
  });

  it("tells that the link is dead and reads the page again", async () => {
    installNetwork({ [CONSUME]: answerOf(410, { error: { message: "Server words" } }) });

    const { container } = await open();

    submitForm(container, { passwords });

    expect(await screen.findByText(words.gone)).toBeInTheDocument();
    expect(strangersOn(container, language)).toEqual([]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it.each([
    ["the server fails", answerOf(500, { error: { message: "Server words" } }), words.failed],
    ["there is no network", noNetwork, words.unexpected],
    ["the answer is malformed", async () => new Response("<html>"), words.unexpected],
  ])("tells of it in our words when %s", async (_name, answer, text) => {
    installNetwork({ [CONSUME]: answer });

    const { container } = await open();

    submitForm(container, { passwords });

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(strangersOn(container, language)).toEqual([]);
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
    expect(strangersOn(container, language)).toEqual([]);
  });
});

describe.each(["uk", "en"] as const)("the page of a dead reset link in %s", (language) => {
  const words = WORDS[language];

  it("offers a new link and the way to the sign-in", async () => {
    installNetwork();

    const { container } = await openView("the dead reset link", { lang: language });

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(words.invalidTitle);
    expect(screen.getByText(words.invalidLine)).toBeInTheDocument();
    expect(screen.getByText(words.invalidText)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: words.requestNew })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
    expect(screen.getByRole("link", { name: words.toLogin })).toHaveAttribute("href", "/login");
    expect(strangersOn(container, language)).toEqual([]);
  });
});
