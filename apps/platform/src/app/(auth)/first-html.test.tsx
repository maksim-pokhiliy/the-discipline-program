import { beforeEach, describe, expect, it, vi } from "vitest";

import { shownIn, strangersOn } from "@app/test/shown-words";
import { resetSignInMocks, TOKEN } from "@app/test/sign-in-mocks";
import { firstHtmlOf, NAME, VIEW_NAMES, type ViewName } from "@app/test/sign-in-pages";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);

const TEXTS: Record<"uk" | "en", Record<ViewName, string[]>> = {
  uk: {
    "the sign-in": [
      "The Discipline Program",
      "Твоя дисципліна визначає твій успіх.",
      "Email",
      "Пароль",
      "Показати пароль",
      "Увійти",
      "Не пам’ятаєш пароль?",
    ],
    "the forgotten password": [
      "Не пам’ятаєш пароль?",
      "Вкажи email, і ми надішлемо посилання, щоб встановити новий пароль.",
      "Email",
      "Надіслати посилання",
    ],
    "the invitation": [
      "Привіт, Марта",
      "Встанови пароль, щоб активувати акаунт.",
      "Посилання діє ще 5 годин.",
      "Email",
      "Пароль",
      "Щонайменше 12 символів",
      "Повтори пароль",
      "Показати пароль",
      "Встановити пароль і продовжити",
    ],
    "the dead link with a new letter": [
      "Це посилання вже не діє",
      "Можливо, його строк минув або вже прийшов новіший лист.",
      "Ми можемо надіслати новий лист із посиланням, щоб встановити пароль.",
      "Надіслати новий лист",
    ],
    "the dead invitation": [
      "Запрошення вже не діє",
      "Можливо, строк посилання минув або ним уже скористалися.",
      "Попроси тренера надіслати нове запрошення.",
      "Перейти до входу",
    ],
    "the reset": [
      "Новий пароль",
      "Придумай новий пароль для входу.",
      "Email",
      "Пароль",
      "Щонайменше 12 символів",
      "Повтори пароль",
      "Показати пароль",
      "Оновити пароль",
    ],
    "the dead reset link": [
      "Посилання вже не діє",
      "Можливо, строк посилання минув або ним уже скористалися.",
      "Попроси нове посилання, і ми надішлемо ще один лист.",
      "Отримати нове посилання",
      "Повернутися до входу",
    ],
  },
  en: {
    "the sign-in": [
      "The Discipline Program",
      "Your Discipline dictates your success.",
      "Email",
      "Password",
      "Show password",
      "Sign In",
      "Forgot password?",
    ],
    "the forgotten password": [
      "Forgot your password?",
      "Enter your email and we'll send you a reset link.",
      "Email",
      "Send reset link",
    ],
    "the invitation": [
      "Welcome, Марта",
      "Set your password to activate your account.",
      "This invite expires in 5 hours.",
      "Email",
      "Password",
      "At least 12 characters",
      "Confirm password",
      "Show password",
      "Set password and continue",
    ],
    "the dead link with a new letter": [
      "This link no longer works",
      "It may have expired, or a newer letter has replaced it.",
      "We can send you a new letter with a link to set your password.",
      "Send a new letter",
    ],
    "the dead invitation": [
      "Invite no longer valid",
      "This invite link may have expired or already been used.",
      "Please contact your coach to request a new invite.",
      "Go to login",
    ],
    "the reset": [
      "Reset your password",
      "Choose a new password for your account.",
      "Email",
      "Password",
      "At least 12 characters",
      "Confirm password",
      "Show password",
      "Update password",
    ],
    "the dead reset link": [
      "Reset link no longer valid",
      "This password reset link may have expired or already been used.",
      "Request a new link from the forgot-password page.",
      "Request a new link",
      "Back to login",
    ],
  },
};

const SWITCH_TO = {
  uk: { code: "en", name: "English" },
  en: { code: "uk", name: "Українська" },
};

beforeEach(() => {
  resetSignInMocks();
});

describe.each(["uk", "en"] as const)("the first HTML of a page in %s", (language) => {
  it.each(VIEW_NAMES)("holds every word of %s", async (view) => {
    const shown = shownIn(await firstHtmlOf(view, { lang: language }));

    expect(TEXTS[language][view].filter((text) => !shown.includes(text))).toEqual([]);
    expect(shown.join("\n")).not.toContain("Loading");
  });

  it.each(VIEW_NAMES)("holds no word of the other language: %s", async (view) => {
    expect(strangersOn(await firstHtmlOf(view, { lang: language }), language, [NAME])).toEqual([]);
  });

  it.each(VIEW_NAMES)("names its language around all of its content: %s", async (view) => {
    const page = await firstHtmlOf(view, { lang: language });
    const heading = page.querySelector("h1");
    const frame = heading?.closest("[lang]");

    expect(frame?.getAttribute("lang")).toBe(language);
    expect(frame && shownIn(frame)).toEqual(shownIn(page));
  });

  it.each(VIEW_NAMES)("holds the link to the other language: %s", async (view) => {
    const page = await firstHtmlOf(view, { lang: language });
    const { code, name } = SWITCH_TO[language];
    const link = page.querySelector(`a[hreflang="${code}"]`);

    expect(link?.textContent).toBe(name);
    expect(link?.getAttribute("href")).toBe(`?lang=${code}`);
    expect(link?.getAttribute("href")).not.toContain(TOKEN);
  });
});
