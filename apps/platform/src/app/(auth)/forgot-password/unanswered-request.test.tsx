import { act, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installNetwork, noAnswer } from "@app/test/auth-network";
import { submitForm } from "@app/test/fill-form";
import { resetSignInMocks } from "@app/test/sign-in-mocks";
import { EMAIL, openView } from "@app/test/sign-in-pages";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);

const WORDS = {
  uk: {
    submit: "Надіслати посилання",
    submitting: "Надсилаємо…",
    failed: "Щось пішло не так. Спробуй ще раз.",
  },
  en: {
    submit: "Send reset link",
    submitting: "Sending...",
    failed: "Something went wrong. Please try again.",
  },
};

const pass = (milliseconds: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });

beforeEach(() => {
  resetSignInMocks();
  installNetwork({ "/api/auth/password-reset/request": noAnswer });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each(["uk", "en"] as const)("a request that nobody answers, in %s", (lang) => {
  it("fails after ten seconds and leaves the form open", async () => {
    const { submit, submitting, failed } = WORDS[lang];
    const { container } = await openView("the forgotten password", { lang });

    vi.useFakeTimers();
    submitForm(container, { email: EMAIL });
    await pass(9_500);

    expect(screen.getByRole("button", { name: submitting })).toBeDisabled();
    expect(screen.queryByText(failed)).not.toBeInTheDocument();

    await pass(1_000);

    expect(screen.getByText(failed)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: submit })).toBeEnabled();
    expect(screen.getByLabelText("Email")).toBeEnabled();
    expect(screen.getByLabelText("Email")).toHaveValue(EMAIL);
  });
});
