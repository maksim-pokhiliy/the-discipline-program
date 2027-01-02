import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerOf, installNetwork, noAnswer, noNetwork } from "@app/test/auth-network";
import { submitForm } from "@app/test/fill-form";
import { strangersOn } from "@app/test/shown-words";
import { rememberLanguage, resetSignInMocks } from "@app/test/sign-in-mocks";
import { EMAIL, openView } from "@app/test/sign-in-pages";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);

const REQUEST = "/api/auth/password-reset/request";

const accepted = answerOf(200, { success: true });

const WORDS = {
  uk: {
    title: "Не пам’ятаєш пароль?",
    line: "Вкажи email, і ми надішлемо посилання, щоб встановити новий пароль.",
    submit: "Надіслати посилання",
    submitting: "Надсилаємо…",
    emailInvalid: "Вкажи правильний email",
    sent: "Якщо з цим email є акаунт, ми надіслали лист із посиланням, щоб встановити новий пароль. Перевір пошту.",
    toLogin: "Повернутися до входу",
    failed: "Щось пішло не так. Спробуй ще раз.",
  },
  en: {
    title: "Forgot your password?",
    line: "Enter your email and we'll send you a reset link.",
    submit: "Send reset link",
    submitting: "Sending...",
    emailInvalid: "Invalid email",
    sent: "If an account exists for that email, we've sent a password reset link. Check your inbox.",
    toLogin: "Back to login",
    failed: "Something went wrong. Please try again.",
  },
};

beforeEach(() => {
  resetSignInMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each(["uk", "en"] as const)("the page of a forgotten password in %s", (language) => {
  const words = WORDS[language];
  const open = () => openView("the forgotten password", { lang: language });

  it("asks for the address", async () => {
    installNetwork();

    const { container } = await open();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(words.title);
    expect(screen.getByText(words.line)).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeEnabled();
    expect(screen.getByRole("button", { name: words.submit })).toBeEnabled();
    expect(strangersOn(container, language)).toEqual([]);
  });

  it("tells of an empty address", async () => {
    const { asked } = installNetwork();
    const { container } = await open();

    submitForm(container, { email: "" });

    expect(await screen.findByText(words.emailInvalid)).toBeInTheDocument();
    expect(strangersOn(container, language)).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("tells of a malformed address in our words, not in the browser's", async () => {
    const { asked } = installNetwork();
    const { container } = await open();

    submitForm(container, { email: "anna" });

    expect(await screen.findByText(words.emailInvalid)).toBeInTheDocument();
    expect(strangersOn(container, language)).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("is busy while the letter is asked for", async () => {
    installNetwork({ [REQUEST]: noAnswer });

    const { container } = await open();

    submitForm(container, { email: EMAIL });

    expect(await screen.findByRole("button", { name: words.submitting })).toBeDisabled();
    expect(strangersOn(container, language)).toEqual([]);
  });

  it("says that the letter was sent if there is an account", async () => {
    installNetwork({ [REQUEST]: accepted });

    const { container } = await open();

    submitForm(container, { email: EMAIL });

    expect(await screen.findByText(words.sent)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: words.toLogin })).toHaveAttribute("href", "/login");
    expect(strangersOn(container, language)).toEqual([]);
  });

  it.each([
    ["too many letters were asked for", answerOf(429, { error: { message: "Server words" } })],
    ["the server fails", answerOf(500, { error: { message: "Server words" } })],
    ["there is no network", noNetwork],
  ])("tells of it in our words when %s", async (_name, answer) => {
    installNetwork({ [REQUEST]: answer });

    const { container } = await open();

    submitForm(container, { email: EMAIL });

    expect(await screen.findByText(words.failed)).toBeInTheDocument();
    expect(strangersOn(container, language)).toEqual([]);
    expect(screen.queryByText(words.sent)).not.toBeInTheDocument();
  });
});

describe("the request of a letter", () => {
  it.each([
    ["the address names Ukrainian", { lang: "uk" }, "en", "uk"],
    ["the address names English", { lang: "en" }, null, "en"],
    ["the browser chose English", {}, "en", "en"],
    ["nobody chose a language", {}, null, "uk"],
  ])("names the language of the page when %s", async (_name, query, cookie, language) => {
    const { askedOf } = installNetwork({ [REQUEST]: accepted });

    rememberLanguage(cookie);

    const { container } = await openView("the forgotten password", query);

    submitForm(container, { email: EMAIL });
    await waitFor(() => expect(askedOf(REQUEST)).toHaveLength(1));

    expect(askedOf(REQUEST)).toEqual([
      { method: "POST", path: REQUEST, body: { email: EMAIL, language } },
    ]);
  });
});
