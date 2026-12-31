import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerOf, installNetwork } from "@app/test/auth-network";
import { submitForm } from "@app/test/fill-form";
import { resetSignInMocks } from "@app/test/sign-in-mocks";
import { EMAIL, openView } from "@app/test/sign-in-pages";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);

const REQUEST = "/api/auth/password-reset/request";

const WORDS = {
  uk: {
    line: "Вкажи email, і ми надішлемо посилання, щоб встановити новий пароль.",
    sent: "Якщо з цим email є акаунт, ми надіслали лист із посиланням, щоб встановити новий пароль. Перевір пошту.",
  },
  en: {
    line: "Enter your email and we'll send you a reset link.",
    sent: "If an account exists for that email, we've sent a password reset link. Check your inbox.",
  },
};

beforeEach(() => {
  resetSignInMocks();
  installNetwork({ [REQUEST]: answerOf(200, { success: true }) });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each(["uk", "en"] as const)("a letter that was asked for, in %s", (lang) => {
  it("is told in the header, in a region that was live before", async () => {
    const { line, sent } = WORDS[lang];
    const { container } = await openView("the forgotten password", { lang });
    const header = screen.getByRole("heading", { level: 1 }).parentElement;

    expect(header).toHaveAttribute("aria-live", "polite");
    expect(header).toContainElement(screen.getByText(line));

    submitForm(container, { email: EMAIL });

    const told = await screen.findByText(sent);

    expect(header).toContainElement(told);
    expect(screen.getAllByText(sent)).toHaveLength(1);
    expect(screen.queryByText(line)).not.toBeInTheDocument();
    expect(container.querySelector("form")).toBeNull();
  });
});
