import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installNetwork, noAnswer } from "@app/test/auth-network";
import { submitForm } from "@app/test/fill-form";
import { strangersOn } from "@app/test/shown-words";
import { resetSignInMocks, TOKEN } from "@app/test/sign-in-mocks";
import { EMAIL, NAME, openView } from "@app/test/sign-in-pages";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);

const PASSWORD = "synthetic-password-1";
const TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

const WORDS = {
  uk: {
    password: "Пароль",
    confirm: "Повтори пароль",
    show: "Показати пароль",
    hide: "Сховати пароль",
    hint: "Щонайменше 12 символів",
    tooShort: "Пароль має містити щонайменше 12 символів",
    tooLong: "Пароль має містити не більше ніж 128 символів",
    mismatch: "Паролі не збігаються",
  },
  en: {
    password: "Password",
    confirm: "Confirm password",
    show: "Show password",
    hide: "Hide password",
    hint: "At least 12 characters",
    tooShort: "String must contain at least 12 character(s)",
    tooLong: "String must contain at most 128 character(s)",
    mismatch: "Passwords do not match",
  },
};

const PAGES = [
  ["the invitation", `/api/invite/${TOKEN}/consume`],
  ["the reset", `/api/auth/password-reset/${TOKEN}/consume`],
] as const;

const CASES = PAGES.flatMap(([view, path]) =>
  (["uk", "en"] as const).map((language) => ({ view, path, language })),
);

beforeEach(() => {
  resetSignInMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each(CASES)("the two fields of $view in $language", ({ view, path, language }) => {
  const words = WORDS[language];
  const open = () => openView(view, { lang: language });

  it("are named, hinted and not filled in with an old password", async () => {
    installNetwork();
    await open();

    const password = screen.getByLabelText(words.password);

    expect(password).toHaveAccessibleDescription(words.hint);
    expect(password).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByLabelText(words.confirm)).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByLabelText("Email")).toHaveValue(EMAIL);
    expect(screen.getByLabelText("Email")).toBeDisabled();
  });

  it("have an eye each, named for both of its states", async () => {
    installNetwork();
    await open();

    const [firstEye, ...otherEyes] = screen.getAllByRole("button", { name: words.show });

    expect(otherEyes).toHaveLength(1);

    if (firstEye) {
      fireEvent.click(firstEye);
    }

    expect(screen.getAllByRole("button", { name: words.hide })).toHaveLength(1);
    expect(screen.getByLabelText(words.password)).toHaveAttribute("type", "text");
    expect(screen.getByLabelText(words.confirm)).toHaveAttribute("type", "password");
  });

  it.each([
    ["empty", "", words.tooShort],
    ["of 11 characters", "a".repeat(11), words.tooShort],
    ["of 129 characters", "a".repeat(129), words.tooLong],
  ])("tell of a password that is %s", async (_name, password, error) => {
    const { asked } = installNetwork();
    const { container } = await open();

    submitForm(container, { passwords: [password, password] });

    expect(await screen.findByText(error)).toBeInTheDocument();
    expect(screen.getByLabelText(words.password)).toHaveAccessibleDescription(error);
    expect(strangersOn(container, language, [NAME, TIMEZONE])).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("tell of two different passwords under the second field", async () => {
    const { asked } = installNetwork();
    const { container } = await open();

    submitForm(container, { passwords: [PASSWORD, `${PASSWORD}2`] });

    expect(await screen.findByText(words.mismatch)).toBeInTheDocument();
    expect(screen.getByLabelText(words.confirm)).toHaveAccessibleDescription(words.mismatch);
    expect(screen.getByLabelText(words.password)).toHaveAccessibleDescription(words.hint);
    expect(strangersOn(container, language, [NAME, TIMEZONE])).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("show the hint again when the error is gone", async () => {
    installNetwork();

    const { container } = await open();

    submitForm(container, { passwords: ["short", "short"] });
    await screen.findByText(words.tooShort);
    fireEvent.change(screen.getByLabelText(words.password), { target: { value: PASSWORD } });

    expect(await screen.findByText(words.hint)).toBeInTheDocument();
    expect(screen.queryByText(words.tooShort)).not.toBeInTheDocument();
  });

  it("are closed while the password is being sent", async () => {
    const { askedOf } = installNetwork({ [path]: noAnswer });
    const { container } = await open();

    submitForm(container, { passwords: [PASSWORD, PASSWORD] });

    await waitFor(() =>
      expect(container.querySelectorAll("input[autocomplete=new-password]:disabled")).toHaveLength(
        2,
      ),
    );
    expect(container.querySelectorAll("button:not([disabled])")).toHaveLength(0);
    expect(askedOf(path)).toHaveLength(1);
  });
});
