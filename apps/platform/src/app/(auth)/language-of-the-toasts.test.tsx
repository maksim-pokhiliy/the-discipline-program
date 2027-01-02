import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerOf, installNetwork, SIGN_IN, wrongCredentials } from "@app/test/auth-network";
import { submitForm } from "@app/test/fill-form";
import { resetSignInMocks, TOKEN } from "@app/test/sign-in-mocks";
import { EMAIL, openView } from "@app/test/sign-in-pages";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);

const PASSWORD = "synthetic-password-1";
const CONSUME_INVITE = `/api/invite/${TOKEN}/consume`;
const CONSUME_RESET = `/api/auth/password-reset/${TOKEN}/consume`;

const consumed = answerOf(200, { email: EMAIL, redirectTo: "/athlete" });

const WORDS = {
  uk: {
    welcomeBack: "З поверненням",
    welcome: "Вітаємо в The Discipline Program",
    passwordSet: "Пароль встановлено. Увійди, щоб продовжити.",
    updated: "Пароль оновлено. Увійди з новим паролем.",
  },
  en: {
    welcomeBack: "Welcome back",
    welcome: "Welcome to The Discipline Program",
    passwordSet: "Password set. Please sign in to continue.",
    updated: "Password updated. Please sign in with your new password.",
  },
};

beforeEach(() => {
  resetSignInMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each(["uk", "en"] as const)("a toast that outlives a page in %s", (lang) => {
  const words = WORDS[lang];

  it("names its language after a sign-in", async () => {
    installNetwork();

    const { container } = await openView("the sign-in", { lang });

    submitForm(container, { email: EMAIL, passwords: [PASSWORD] });

    expect(await screen.findByText(words.welcomeBack)).toHaveAttribute("lang", lang);
  });

  it("names its language after an invitation", async () => {
    installNetwork({ [CONSUME_INVITE]: consumed });

    const { container } = await openView("the invitation", { lang });

    submitForm(container, { passwords: [PASSWORD, PASSWORD] });

    expect(await screen.findByText(words.welcome)).toHaveAttribute("lang", lang);
  });

  it("names its language when the invited person has to sign in", async () => {
    installNetwork({ [CONSUME_INVITE]: consumed, [SIGN_IN]: wrongCredentials });

    const { container } = await openView("the invitation", { lang });

    submitForm(container, { passwords: [PASSWORD, PASSWORD] });

    expect(await screen.findByText(words.passwordSet)).toHaveAttribute("lang", lang);
  });

  it("names its language after a reset", async () => {
    installNetwork({ [CONSUME_RESET]: consumed });

    const { container } = await openView("the reset", { lang });

    submitForm(container, { passwords: [PASSWORD, PASSWORD] });

    expect(await screen.findByText(words.updated)).toHaveAttribute("lang", lang);
  });
});
