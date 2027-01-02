import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { type LoginFormData } from "@repo/contracts/iam/auth";

import { render } from "../../test/render";

import { LoginForm, type LoginFormWords } from "./index";

const EMAIL = "anna@orders.test";
const PASSWORD = "synthetic-password-1";
const ENGLISH = /[A-Za-z]{2,}/g;

const WORDS: LoginFormWords = {
  email: "Пошта",
  password: "Пароль",
  showPassword: "Показати пароль",
  hidePassword: "Сховати пароль",
  submit: "Увійти",
  submitting: "Входимо…",
  emailInvalid: "Вкажи правильну пошту",
  passwordTooShort: "Пароль закороткий",
  passwordTooLong: "Пароль задовгий",
};

const send = (page: HTMLElement, email: string, password: string): void => {
  const button = page.querySelector("button[type=submit]");

  page
    .querySelectorAll("input[type=email]")
    .forEach((input) => fireEvent.change(input, { target: { value: email } }));
  page
    .querySelectorAll("input[type=password]")
    .forEach((input) => fireEvent.change(input, { target: { value: password } }));

  if (button) {
    fireEvent.click(button);
  }
};

const englishIn = (page: HTMLElement): string[] =>
  [
    page.textContent ?? "",
    ...Array.from(
      page.querySelectorAll("[aria-label]"),
      (element) => element.getAttribute("aria-label") ?? "",
    ),
  ].flatMap((text) => text.match(ENGLISH) ?? []);

describe("the form of a sign-in in the words it is given", () => {
  it("names its fields, its eye and its button by them", () => {
    const { container, rerender } = render(<LoginForm onSubmit={vi.fn()} words={WORDS} />);

    expect(screen.getByLabelText("Пошта")).toBeEnabled();
    expect(screen.getByLabelText("Пароль")).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: "Увійти" })).toBeEnabled();
    expect(englishIn(container)).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Показати пароль" }));

    expect(screen.getByRole("button", { name: "Сховати пароль" })).toBeEnabled();
    expect(screen.getByLabelText("Пароль")).toHaveAttribute("type", "text");

    rerender(<LoginForm onSubmit={vi.fn()} words={WORDS} isLoading />);

    expect(screen.getByRole("button", { name: "Входимо…" })).toBeDisabled();
    expect(englishIn(container)).toEqual([]);
  });

  it.each([
    ["empty", "", "Пароль закороткий"],
    ["of 11 characters", "a".repeat(11), "Пароль закороткий"],
    ["of 129 characters", "a".repeat(129), "Пароль задовгий"],
  ])("tells of its errors by them: a password that is %s", async (_name, password, error) => {
    const onSubmit = vi.fn<(data: LoginFormData) => void>();
    const { container } = render(<LoginForm onSubmit={onSubmit} words={WORDS} />);

    send(container, "", password);

    expect(await screen.findByText(error)).toBeInTheDocument();
    expect(screen.getByText("Вкажи правильну пошту")).toBeInTheDocument();
    expect(englishIn(container)).toEqual([]);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("tells of a malformed address by them when the browser is told not to", async () => {
    const onSubmit = vi.fn<(data: LoginFormData) => void>();
    const onBubble = vi.fn<(event: Event) => void>();
    const { container } = render(<LoginForm onSubmit={onSubmit} words={WORDS} noValidate />);

    container.addEventListener("invalid", onBubble, true);
    send(container, "anna", PASSWORD);

    expect(await screen.findByText("Вкажи правильну пошту")).toBeInTheDocument();
    expect(onBubble).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("tells of a malformed address in English when only the browser is told not to", async () => {
    const onSubmit = vi.fn<(data: LoginFormData) => void>();
    const { container } = render(<LoginForm onSubmit={onSubmit} noValidate />);

    send(container, "anna", PASSWORD);

    expect(await screen.findByText("Invalid email address")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("gives what was typed", async () => {
    const onSubmit = vi.fn<(data: LoginFormData) => void>();
    const { container } = render(<LoginForm onSubmit={onSubmit} words={WORDS} noValidate />);

    send(container, EMAIL, PASSWORD);

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({ email: EMAIL, password: PASSWORD });
  });
});
