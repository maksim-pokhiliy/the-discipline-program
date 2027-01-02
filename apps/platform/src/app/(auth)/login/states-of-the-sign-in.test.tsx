import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as AuthClient from "@repo/auth/client";

import {
  answerOf,
  installNetwork,
  noAnswer,
  noNetwork,
  PROVIDERS,
  SESSION,
  SIGN_IN,
  wrongCredentials,
} from "@app/test/auth-network";
import { submitForm } from "@app/test/fill-form";
import { strangersOn } from "@app/test/shown-words";
import { resetSignInMocks, router } from "@app/test/sign-in-mocks";
import { EMAIL, openView } from "@app/test/sign-in-pages";

const { signIn } = vi.hoisted(() => ({ signIn: vi.fn<typeof AuthClient.signIn>() }));

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);
vi.mock("@repo/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof AuthClient>()),
  signIn,
}));

const original = await vi.importActual<typeof AuthClient>("@repo/auth/client");

const PASSWORD = "synthetic-password-1";
const SHORT_PASSWORD = "a".repeat(11);
const LONG_PASSWORD = "a".repeat(129);

const WORDS = {
  uk: {
    password: "Пароль",
    show: "Показати пароль",
    hide: "Сховати пароль",
    submitting: "Входимо…",
    emailInvalid: "Вкажи правильний email",
    tooShort: "Пароль має містити щонайменше 12 символів",
    tooLong: "Пароль має містити не більше ніж 128 символів",
    wrong: "Неправильний email або пароль",
    unreachable: "Не вдалося зв’язатися із сервером. Перевір інтернет і спробуй ще раз.",
    close: "Закрити",
    welcome: "З поверненням",
    forgot: "Не пам’ятаєш пароль?",
  },
  en: {
    password: "Password",
    show: "Show password",
    hide: "Hide password",
    submitting: "Signing in...",
    emailInvalid: "Invalid email address",
    tooShort: "Password must be at least 12 characters",
    tooLong: "Password must be at most 128 characters",
    wrong: "Invalid email or password",
    unreachable: "Could not reach the server. Check your connection and try again.",
    close: "Close",
    welcome: "Welcome back",
    forgot: "Forgot password?",
  },
};

beforeEach(() => {
  resetSignInMocks();
  signIn.mockReset().mockImplementation(original.signIn);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(["uk", "en"] as const)("the sign-in in %s", (language) => {
  const words = WORDS[language];

  const open = () => openView("the sign-in", { lang: language });

  it("names the eye of the password for both of its states", async () => {
    installNetwork();
    await open();

    fireEvent.click(screen.getByRole("button", { name: words.show }));

    expect(screen.getByRole("button", { name: words.hide })).toBeInTheDocument();
    expect(screen.getByLabelText(words.password)).toHaveAttribute("type", "text");
  });

  it("leads to the page of a forgotten password", async () => {
    installNetwork();
    await open();

    expect(screen.getByRole("link", { name: words.forgot })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
  });

  it("tells of a malformed address in our words, not in the browser's", async () => {
    const { asked } = installNetwork();
    const { container } = await open();

    submitForm(container, { email: "anna", passwords: [PASSWORD] });

    expect(await screen.findByText(words.emailInvalid)).toBeInTheDocument();
    expect(strangersOn(container, language)).toEqual([]);
    expect(asked).toEqual([]);
  });

  it.each([
    ["an empty password", "", words.tooShort],
    ["a password of 11 characters", SHORT_PASSWORD, words.tooShort],
    ["a password of 129 characters", LONG_PASSWORD, words.tooLong],
  ])("tells of an empty address and of %s", async (_name, password, error) => {
    const { asked } = installNetwork();
    const { container } = await open();

    submitForm(container, { email: "", passwords: [password] });

    expect(await screen.findByText(error)).toBeInTheDocument();
    expect(screen.getByText(words.emailInvalid)).toBeInTheDocument();
    expect(strangersOn(container, language)).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("is busy while the server is asked", async () => {
    installNetwork({ [SIGN_IN]: noAnswer });

    const { container } = await open();

    submitForm(container, { email: EMAIL, passwords: [PASSWORD] });

    expect(await screen.findByRole("button", { name: words.submitting })).toBeDisabled();
    expect(strangersOn(container, language)).toEqual([]);
  });

  it("tells of a wrong password and lets the alert be closed", async () => {
    installNetwork({ [SIGN_IN]: wrongCredentials });

    const { container } = await open();

    submitForm(container, { email: EMAIL, passwords: [PASSWORD] });

    expect(await screen.findByRole("alert")).toHaveTextContent(words.wrong);
    expect(strangersOn(container, language)).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: words.close }));

    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("welcomes back and goes on without a new load of the page", async () => {
    installNetwork();

    const { container } = await open();

    submitForm(container, { email: EMAIL, passwords: [PASSWORD] });

    expect(await screen.findByText(words.welcome)).toBeInTheDocument();
    expect(strangersOn(container, language)).toEqual([]);
    expect(router.replace.mock.calls).toEqual([["/athlete"]]);
  });

  it("stays on the page with the words in the form when there is no network", async () => {
    installNetwork({ [PROVIDERS]: noNetwork, [SIGN_IN]: noNetwork, [SESSION]: noNetwork });

    const { container } = await open();

    submitForm(container, { email: EMAIL, passwords: [PASSWORD] });

    expect(await screen.findByRole("alert")).toHaveTextContent(words.unreachable);
    expect(signIn).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Email")).toHaveValue(EMAIL);
    expect(screen.getByLabelText(words.password)).toHaveValue(PASSWORD);
    expect(screen.queryByText(words.welcome)).not.toBeInTheDocument();
    expect(strangersOn(container, language)).toEqual([]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it.each([
    ["the network is lost on the way", { [SIGN_IN]: noNetwork }],
    [
      "the answer is no JSON",
      { [SIGN_IN]: async () => new Response("<html>Bad gateway</html>", { status: 502 }) },
    ],
    ["the answer has no address", { [SIGN_IN]: answerOf(200, {}) }],
    ["the session cannot be read", { [SESSION]: noNetwork }],
    ["the session is empty", { [SESSION]: answerOf(200, {}) }],
  ])("says that the server was not reached when %s", async (_name, answers) => {
    installNetwork(answers);

    const { container } = await open();

    submitForm(container, { email: EMAIL, passwords: [PASSWORD] });

    expect(await screen.findByRole("alert")).toHaveTextContent(words.unreachable);
    expect(screen.getByRole("alert").textContent).toBe(words.unreachable);
    expect(screen.queryByText(words.welcome)).not.toBeInTheDocument();
    expect(strangersOn(container, language)).toEqual([]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("says the same when the client of the sign-in gives no result", async () => {
    installNetwork();
    signIn.mockResolvedValueOnce(undefined);

    const { container } = await open();

    submitForm(container, { email: EMAIL, passwords: [PASSWORD] });

    expect(await screen.findByRole("alert")).toHaveTextContent(words.unreachable);
    expect(screen.queryByText(words.welcome)).not.toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
  });
});
